package llmbackend

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/modelladder"
)

func askedTextOf(t *testing.T, modelName string, answer string) (map[string]any, Response) {
	t.Helper()
	secretPath := filepath.Join(t.TempDir(), "openrouter-api-key")
	if errorValue := os.WriteFile(secretPath, []byte("sk-test"), 0o600); errorValue != nil {
		t.Fatal(errorValue)
	}
	var asked map[string]any
	backend := OpenRouterBackend{
		KeyPath:   secretPath,
		BaseURL:   "https://openrouter.test/api/v1/chat/completions",
		ModelName: modelName,
		HTTPClient: &http.Client{Transport: roundTripFunc(func(request *http.Request) (*http.Response, error) {
			json.NewDecoder(request.Body).Decode(&asked)
			return &http.Response{StatusCode: http.StatusOK, Body: io.NopCloser(strings.NewReader(answer)), Header: make(http.Header)}, nil
		})},
	}
	response, errorValue := backend.CompleteText(context.Background(), TextRequest{
		Messages:              []Message{{Role: "user", Content: "hello"}},
		EnableResponseHealing: true,
	})
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	return asked, response
}

func TestARequestForALadderModelOffersTheModelsAfterIt(t *testing.T) {
	asked, _ := askedTextOf(t, modelladder.PrimaryModel, `{"choices":[{"finish_reason":"stop","message":{"content":"ok"}}]}`)

	offered, isList := asked["models"].([]any)
	expected := []any{modelladder.PrimaryModel}
	for _, modelName := range modelladder.FallbackModels(modelladder.PrimaryModel) {
		expected = append(expected, modelName)
	}
	if !isList || len(offered) < 2 || !slices.Equal(offered, expected) {
		t.Fatalf("a request for the primary model must offer the ladder after it in the same request, got %v", asked["models"])
	}
}

func TestARequestForAModelOffTheLadderOffersNoList(t *testing.T) {
	asked, _ := askedTextOf(t, "example/elsewhere", `{"choices":[{"finish_reason":"stop","message":{"content":"ok"}}]}`)

	if _, isOffered := asked["models"]; isOffered {
		t.Fatalf("a model the ladder does not name has nothing after it to offer, got %v", asked["models"])
	}
}

func TestTheModelOpenRouterSaysAnsweredIsTheOneRecorded(t *testing.T) {
	_, response := askedTextOf(t, modelladder.PrimaryModel, `{"model":"example/fallback","choices":[{"finish_reason":"stop","message":{"content":"ok"}}]}`)

	if response.Model != "example/fallback" {
		t.Fatalf("an answer a later model gave must be recorded as that model's, got %q", response.Model)
	}
}

func TestAStreamRecordsTheModelItsChunksName(t *testing.T) {
	stream := "data: {\"model\":\"example/fallback\",\"choices\":[{\"delta\":{\"role\":\"assistant\",\"content\":\"ok\"},\"finish_reason\":\"stop\"}]}\n\ndata: [DONE]\n\n"

	response, errorValue := assembleStream(strings.NewReader(stream), &streamProgress{})

	if errorValue != nil {
		t.Fatal(errorValue)
	}
	if response.Model != "example/fallback" {
		t.Fatalf("expected the model the stream named, got %q", response.Model)
	}
}
