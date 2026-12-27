// Package modelladder is the only place a model is named.
package modelladder

import (
	"net/url"
	"slices"
	"strings"
)

const (
	Endpoint = "https://openrouter.ai/api/v1"

	PrimaryModel      = "meta/muse-ember-1.1"
	EmbeddingModel    = "google/embeddinggemma-2"
	ImageModel        = "google/gemini-3.1-flash-lite-image"
	DecisionModel     = "~typesafe/jev-latest"
	VisualReviewModel = "cloudflare/clef-2"

	EmbeddingDimensions = 768
)

var DegradedModels = []string{
	"meta/muse-ember-1.1:free",
	"meta/muse-ember",
	"~z-ai/glm-flash-latest",
	"~google/gemini-hydrogen-latest",
}

// OpenRouter answers with the first model in a request's models list that it
// can serve, and refuses a list longer than three: "'models' array must have 3
// items or fewer."
// https://openrouter.ai/docs/features/model-routing
const ModelsPerRequest = 3

var Tiers = []string{"xlow", "low", "medium", "high", "xhigh", "max"}

// OpenRouter balances a request across a model's providers by price unless
// the request names a sort.
// https://openrouter.ai/docs/features/provider-routing
const ProviderSort = "throughput"

// OpenRouter's effort levels: none, minimal, low, medium, high, xhigh, max.
// https://openrouter.ai/docs/use-cases/reasoning-tokens
var reasoningEffortByTier = map[string]string{
	"xlow":   "minimal",
	"low":    "minimal",
	"medium": "low",
	"high":   "high",
	"xhigh":  "xhigh",
	"max":    "max",
}

func ReasoningEffort(tier string) string {
	return reasoningEffortByTier[strings.TrimSpace(tier)]
}

type Rung struct {
	Endpoint             string   `json:"endpoint,omitempty"`
	Model                string   `json:"model"`
	FallbackModels       []string `json:"fallbackModels,omitempty"`
	Dimensions           int      `json:"dimensions,omitempty"`
	APIKeyPath           string   `json:"apiKeyPath,omitempty"`
	ProviderSort         string   `json:"providerSort,omitempty"`
	ReasoningEffort      string   `json:"reasoningEffort,omitempty"`
	RequesterEmailHeader string   `json:"requesterEmailHeader,omitempty"`
}

type Document struct {
	Tiers        map[string][]Rung `json:"tiers"`
	Embedding    Rung              `json:"embedding"`
	Decision     Rung              `json:"decision"`
	VisualReview Rung              `json:"visualReview"`
}

// OpenRouter serves decision-only models on its alpha decisions route, not on
// chat completions. github.com/OpenRouterTeam/go-sdk decisions.go
const DecisionsPath = "/api/alpha/decisions"

const chatAPIPath = "/api/v1"

func DecisionsURL(modelEndpoint string) string {
	root := apiRootOf(modelEndpoint)
	if root == "" {
		root = apiRootOf(Endpoint)
	}
	return root + DecisionsPath
}

func apiRootOf(rawURL string) string {
	parsed, errorValue := url.Parse(strings.TrimSpace(rawURL))
	if errorValue != nil || parsed.Scheme == "" || parsed.Host == "" {
		return ""
	}
	origin := parsed.Scheme + "://" + parsed.Host
	prefix, _, isUnderTheChatAPI := strings.Cut(parsed.Path, chatAPIPath)
	if !isUnderTheChatAPI {
		return origin
	}
	return origin + strings.TrimSuffix(prefix, "/")
}

func ModelNames() []string {
	return append([]string{PrimaryModel}, DegradedModels...)
}

// FallbackModels are the models after modelName on the ladder that one
// request for it can offer.
func FallbackModels(modelName string) []string {
	ladder := ModelNames()
	position := slices.Index(ladder, modelName)
	if position < 0 {
		return nil
	}
	return slices.Clone(ladder[position+1 : min(position+ModelsPerRequest, len(ladder))])
}

func rungsForOneTier(tier string, endpointURL string, apiKeyPath string) []Rung {
	rungs := []Rung{}
	for _, modelName := range ModelNames() {
		rungs = append(rungs, Rung{
			Endpoint:        endpointURL,
			Model:           modelName,
			FallbackModels:  FallbackModels(modelName),
			APIKeyPath:      apiKeyPath,
			ProviderSort:    ProviderSort,
			ReasoningEffort: ReasoningEffort(tier),
		})
	}
	return rungs
}

func LanguageModelDocument(endpointURL string, apiKeyPath string) Document {
	reachedEndpoint := strings.TrimSpace(endpointURL)
	if reachedEndpoint == "" {
		reachedEndpoint = Endpoint
	}
	tiers := map[string][]Rung{}
	for _, tier := range Tiers {
		tiers[tier] = rungsForOneTier(tier, reachedEndpoint, apiKeyPath)
	}
	return Document{
		Tiers:        tiers,
		Embedding:    Rung{Model: EmbeddingModel, Dimensions: EmbeddingDimensions},
		Decision:     Rung{Endpoint: DecisionsURL(reachedEndpoint), Model: DecisionModel, APIKeyPath: apiKeyPath},
		VisualReview: Rung{Endpoint: DecisionsURL(reachedEndpoint), Model: VisualReviewModel, APIKeyPath: apiKeyPath},
	}
}

func TierModelNames() map[string]string {
	modelNames := map[string]string{}
	for _, tier := range Tiers {
		modelNames[tier] = PrimaryModel
	}
	return modelNames
}
