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
)

const residualPersonalDataQuestion = "Does the text still reveal personal data about an individual: a home address, health or medical condition, bank account, personal email, salary, evaluation, legal, financial or religious circumstances? A {{kind:hex}} token is already hidden and reveals nothing. Business addresses, company emails, money amounts, dates and order numbers are not personal data."

const residualPersonalDataThreshold = 0.5

type residualSample struct {
	Category   string `json:"category"`
	Text       string `json:"text"`
	IsPersonal bool   `json:"isPersonal"`
}

type workersAIClient struct {
	accountID string
	token     string
	http      *http.Client
}

type clefAnswer struct {
	Result struct {
		Answers map[string]struct {
			Noul float64 `json:"noul"`
		} `json:"answers"`
	} `json:"result"`
	Success bool `json:"success"`
}

func workersAIClientFromEnvironment(t *testing.T) workersAIClient {
	t.Helper()
	client := workersAIClient{accountID: os.Getenv("CLOUDFLARE_ACCOUNT_ID"), token: os.Getenv("CLOUDFLARE_API_TOKEN"), http: &http.Client{Timeout: 30 * time.Second}}
	if client.accountID == "" || client.token == "" {
		t.Fatal("CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN must name a Workers AI account")
	}
	return client
}

func (client workersAIClient) residualProbability(model string, state string) (float64, time.Duration, error) {
	document, _ := json.Marshal(map[string]any{
		"model":     model,
		"state":     state,
		"questions": map[string]any{"personal": map[string]string{"type": "noul", "instructions": residualPersonalDataQuestion}},
	})
	address := "https://api.cloudflare.com/client/v4/accounts/" + client.accountID + "/ai/run/@cf/cloudflare/" + model
	request, _ := http.NewRequestWithContext(context.Background(), http.MethodPost, address, bytes.NewReader(document))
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
	var answer clefAnswer
	if json.Unmarshal(body, &answer) != nil || !answer.Success {
		return 0, latency, fmt.Errorf("workers ai answered %d: %s", response.StatusCode, body)
	}
	return answer.Result.Answers["personal"].Noul, latency, nil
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

func TestClefFindsPersonalDataTheMaskingLeftBehind(t *testing.T) {
	client := workersAIClientFromEnvironment(t)
	samples := residualSamples(t)
	masker := NewMasker()
	for _, model := range []string{"clef-flash", "clef"} {
		t.Run(model, func(t *testing.T) {
			client.residualProbability(model, "warm-up")
			tallies := map[string]*categoryTally{}
			latencies := make([]time.Duration, 0, len(samples))
			for _, sample := range samples {
				state := masker.MaskText(sample.Text, NewSubstitutions())
				probability, latency, errorValue := client.residualProbability(model, state)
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
