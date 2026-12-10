package modelladder

import (
	"slices"
	"strings"
	"testing"
)

func TestEveryTierReachesTheSameLadderOnThePlane(t *testing.T) {
	document := LanguageModelDocument("", "/run/example-key")
	if len(document.Tiers) != len(Tiers) {
		t.Fatalf("expected one rung list per tier, got %d", len(document.Tiers))
	}
	for _, tier := range Tiers {
		rungs := document.Tiers[tier]
		if len(rungs) != len(ModelNames()) {
			t.Fatalf("%s: expected the primary model and every degraded one, got %+v", tier, rungs)
		}
		for rungIndex, rung := range rungs {
			if rung.Model != ModelNames()[rungIndex] {
				t.Fatalf("%s: rung %d must be %q, got %q", tier, rungIndex, ModelNames()[rungIndex], rung.Model)
			}
			if rung.Endpoint != Endpoint || rung.APIKeyPath != "/run/example-key" {
				t.Fatalf("%s: rung %d lost its endpoint or key path: %+v", tier, rungIndex, rung)
			}
		}
	}
}

func TestThePlaneAndTheDeviceReachTheSameModel(t *testing.T) {
	planeDocument := LanguageModelDocument("", "/run/example-key")
	deviceModelNames := TierModelNames()
	for _, tier := range Tiers {
		deviceModelName, isNamed := deviceModelNames[tier]
		if !isNamed {
			t.Fatalf("the device names no model for the %s tier", tier)
		}
		if planeDocument.Tiers[tier][0].Model != deviceModelName {
			t.Fatalf("the %s tier runs %q on the plane and %q on a device", tier, planeDocument.Tiers[tier][0].Model, deviceModelName)
		}
	}
}

func TestAnEndpointWithNoKeyPathNamesNone(t *testing.T) {
	document := LanguageModelDocument("", "")
	for _, tier := range Tiers {
		for _, rung := range document.Tiers[tier] {
			if rung.APIKeyPath != "" {
				t.Fatalf("%s named a key path nobody gave it: %q", tier, rung.APIKeyPath)
			}
		}
	}
}

func TestEveryModelNameIsAProviderQualifiedIdentifier(t *testing.T) {
	for _, modelName := range append(ModelNames(), EmbeddingModel, ImageModel, DecisionModel, VisualReviewModel) {
		if !strings.Contains(modelName, "/") {
			t.Fatalf("%q is not a model identifier an endpoint would recognize", modelName)
		}
	}
}

func TestEveryRungAsksForTheSameServingAndTheTiersOwnEffort(t *testing.T) {
	document := LanguageModelDocument("", "")
	for _, tier := range Tiers {
		for _, rung := range document.Tiers[tier] {
			if rung.ProviderSort != ProviderSort {
				t.Fatalf("%s rung lost the serving preference: %+v", tier, rung)
			}
			if rung.ReasoningEffort != ReasoningEffort(tier) {
				t.Fatalf("%s rung thinks at %q, the tier says %q", tier, rung.ReasoningEffort, ReasoningEffort(tier))
			}
		}
	}
}

func TestEveryTierNamesAReasoningEffortAndNoneTurnsThinkingOff(t *testing.T) {
	for _, tier := range Tiers {
		if ReasoningEffort(tier) == "" {
			t.Fatalf("the %s tier names no reasoning effort", tier)
		}
		if ReasoningEffort(tier) == "none" {
			t.Fatalf("the %s tier turns thinking off, which %s refuses", tier, PrimaryModel)
		}
	}
	if ReasoningEffort("xlow") != "minimal" {
		t.Fatalf("xlow thinks the least, got %q", ReasoningEffort("xlow"))
	}
	if ReasoningEffort("unknown") != "" {
		t.Fatal("a tier nobody defined must not be given an effort")
	}
}

func TestThePlaneAsksTheDecisionModelBesideTheChatModels(t *testing.T) {
	cases := map[string]string{
		"":                               "https://openrouter.ai" + DecisionsPath,
		"https://gateway.example/api/v1": "https://gateway.example" + DecisionsPath,
		"http://127.0.0.1:8080/v1":       "http://127.0.0.1:8080" + DecisionsPath,
	}
	for endpointURL, expectedDecisionsURL := range cases {
		decision := LanguageModelDocument(endpointURL, "/run/example-key").Decision
		if decision.Endpoint != expectedDecisionsURL || decision.Model != DecisionModel || decision.APIKeyPath != "/run/example-key" {
			t.Fatalf("model endpoint %q: expected the decision model at %q with the same key, got %+v", endpointURL, expectedDecisionsURL, decision)
		}
	}
}

func TestThePlaneAsksTheVisualReviewerOnTheDecisionsRoute(t *testing.T) {
	document := LanguageModelDocument("https://gateway.example/api/v1", "/run/example-key")
	if document.VisualReview.Endpoint != document.Decision.Endpoint || document.VisualReview.Model != VisualReviewModel || document.VisualReview.APIKeyPath != "/run/example-key" {
		t.Fatalf("expected the visual reviewer beside the decision model with the same key, got %+v", document.VisualReview)
	}
}

func TestTheEmbeddingRungNamesAModelAndWidthButNoEndpoint(t *testing.T) {
	document := LanguageModelDocument("https://models.example.com/v1", "/run/example-key")

	if document.Embedding.Model != EmbeddingModel || document.Embedding.Dimensions != EmbeddingDimensions {
		t.Fatalf("the embedding rung is %+v", document.Embedding)
	}
	if document.Embedding.Endpoint != "" || document.Embedding.APIKeyPath != "" {
		t.Fatalf("the agent reaches embeddings through capabilityd, so the rung names no endpoint or key: %+v", document.Embedding)
	}
}

func TestEachRungOffersTheNextModelsSoNoneIsSkipped(t *testing.T) {
	for _, tier := range Tiers {
		rungs := LanguageModelDocument("", "").Tiers[tier]
		for rungIndex, rung := range rungs {
			if 1+len(rung.FallbackModels) > ModelsPerRequest {
				t.Fatalf("%s rung %d offers %d models, and OpenRouter refuses more than %d", tier, rungIndex, 1+len(rung.FallbackModels), ModelsPerRequest)
			}
			if slices.Contains(rung.FallbackModels, rung.Model) {
				t.Fatalf("%s rung %d offers its own model again: %+v", tier, rungIndex, rung)
			}
			if rungIndex == 0 {
				continue
			}
			previous := rungs[rungIndex-1]
			if len(previous.FallbackModels) == 0 || previous.FallbackModels[0] != rung.Model {
				t.Fatalf("%s rung %d must offer %q right after its own model, got %v", tier, rungIndex-1, rung.Model, previous.FallbackModels)
			}
		}
		if last := rungs[len(rungs)-1]; len(last.FallbackModels) != 0 {
			t.Fatalf("%s's last rung has nothing after it, yet offers %v", tier, last.FallbackModels)
		}
	}
}

func TestAModelOffTheLadderHasNoFallbackModels(t *testing.T) {
	if fallbackModels := FallbackModels("example/elsewhere"); fallbackModels != nil {
		t.Fatalf("expected none, got %v", fallbackModels)
	}
}
