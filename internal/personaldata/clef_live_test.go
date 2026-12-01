//go:build llmeval

package personaldata

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"slices"
	"testing"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/modelladder"
)

const residualPersonalDataThreshold = 0.5

type residualSample struct {
	Category   string `json:"category"`
	Text       string `json:"text"`
	IsPersonal bool   `json:"isPersonal"`
}

type decider struct {
	name    string
	address string
	token   string
	model   string
	unwraps bool
	http    *http.Client
}

type decisionAnswers struct {
	Answers map[string]struct {
		Noul float64 `json:"noul"`
	} `json:"answers"`
}

type workersAIAnswer struct {
	Result  decisionAnswers `json:"result"`
	Success bool            `json:"success"`
}

func requiredEnvironment(t *testing.T, names ...string) []string {
	t.Helper()
	values := make([]string, 0, len(names))
	for _, name := range names {
		value := os.Getenv(name)
		if value == "" {
			t.Fatalf("%s must be set", name)
		}
		values = append(values, value)
	}
	return values
}

func decidersFromEnvironment(t *testing.T) []decider {
	t.Helper()
	cloudflare := requiredEnvironment(t, "CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN")
	openRouterKey := requiredEnvironment(t, "OPENROUTER_API_KEY")[0]
	client := &http.Client{Timeout: 30 * time.Second}
	workersAI := func(model string) decider {
		return decider{name: "workers-ai/" + model, address: "https://api.cloudflare.com/client/v4/accounts/" + cloudflare[0] + "/ai/run/@cf/cloudflare/" + model, token: cloudflare[1], model: model, unwraps: true, http: client}
	}
	openRouter := func(model string) decider {
		return decider{name: "openrouter/" + model, address: modelladder.DecisionsURL(modelladder.Endpoint), token: openRouterKey, model: model, http: client}
	}
	return []decider{workersAI("clef-flash"), workersAI("clef"), openRouter(modelladder.DecisionModel), openRouter("cloudflare/clef"), openRouter("google/gemini-decision-1")}
}

func (client decider) residualProbability(question, state string) (float64, time.Duration, error) {
	document, _ := json.Marshal(map[string]any{
		"model":     client.model,
		"state":     state,
		"questions": map[string]any{"personal": map[string]string{"type": "noul", "instructions": question}},
	})
	request, _ := http.NewRequestWithContext(context.Background(), http.MethodPost, client.address, bytes.NewReader(document))
	request.Header.Set("Authorization", "Bearer "+client.token)
	request.Header.Set("Content-Type", "application/json")
	startedAt := time.Now()
	response, errorValue := client.http.Do(request)
	if errorValue != nil {
		return 0, 0, errorValue
	}
	defer response.Body.Close()
	body, errorValue := io.ReadAll(response.Body)
	latency := time.Since(startedAt)
	if errorValue != nil {
		return 0, latency, errorValue
	}
	answers, isRead := client.answersOf(body)
	if response.StatusCode >= http.StatusBadRequest || !isRead {
		return 0, latency, fmt.Errorf("%s answered %d: %s", client.name, response.StatusCode, body)
	}
	answer, isAnswered := answers.Answers["personal"]
	if !isAnswered {
		return 0, latency, fmt.Errorf("%s answered without the question: %s", client.name, body)
	}
	return answer.Noul, latency, nil
}

func (client decider) answersOf(body []byte) (decisionAnswers, bool) {
	if !client.unwraps {
		var answers decisionAnswers
		return answers, json.Unmarshal(body, &answers) == nil
	}
	var wrapped workersAIAnswer
	return wrapped.Result, json.Unmarshal(body, &wrapped) == nil && wrapped.Success
}

func residualSamples(t *testing.T) []residualSample {
	t.Helper()
	document, errorValue := os.ReadFile("testdata/residual_personal_data.json")
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	var samples []residualSample
	if errorValue := json.Unmarshal(document, &samples); errorValue != nil {
		t.Fatal(errorValue)
	}
	return samples
}

type categoryTally struct {
	total  int
	missed int
}

func residualPersonalDataQuestion(t *testing.T) string {
	t.Helper()
	document, errorValue := os.ReadFile("../../web/src/lib/server/residual-personal-data-question.json")
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	var asked struct {
		Question string `json:"question"`
	}
	if errorValue := json.Unmarshal(document, &asked); errorValue != nil || asked.Question == "" {
		t.Fatalf("the web app's question is unreadable: %v", errorValue)
	}
	return asked.Question
}

func TestDecisionModelsFindPersonalDataTheMaskingLeftBehind(t *testing.T) {
	samples := residualSamples(t)
	question := residualPersonalDataQuestion(t)
	masker := NewMasker()
	for _, client := range decidersFromEnvironment(t) {
		t.Run(client.name, func(t *testing.T) {
			client.residualProbability(question, "warm-up")
			tallies := map[string]*categoryTally{}
			latencies := make([]time.Duration, 0, len(samples))
			for _, sample := range samples {
				state := tokenPattern.ReplaceAllString(masker.MaskText(sample.Text, NewSubstitutions()), HiddenValueMarker)
				probability, latency, errorValue := client.residualProbability(question, state)
				if errorValue != nil {
					t.Fatalf("%q: %v", state, errorValue)
				}
				latencies = append(latencies, latency)
				tally := tallies[sample.Category]
				if tally == nil {
					tally = &categoryTally{}
					tallies[sample.Category] = tally
				}
				tally.total++
				if (probability >= residualPersonalDataThreshold) != sample.IsPersonal {
					tally.missed++
					t.Logf("wrong: p=%.2f want personal=%v %q", probability, sample.IsPersonal, state)
				}
			}
			for _, category := range slices.Sorted(mapKeys(tallies)) {
				t.Logf("%-30s wrong %d of %d", category, tallies[category].missed, tallies[category].total)
			}
			slices.Sort(latencies)
			t.Logf("latency p50=%dms p90=%dms max=%dms over %d calls", latencies[len(latencies)/2].Milliseconds(), latencies[len(latencies)*9/10].Milliseconds(), latencies[len(latencies)-1].Milliseconds(), len(latencies))
		})
	}
}

func mapKeys[Value any](values map[string]Value) func(func(string) bool) {
	return func(yield func(string) bool) {
		for key := range values {
			if !yield(key) {
				return
			}
		}
	}
}
