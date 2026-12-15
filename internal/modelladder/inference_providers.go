package modelladder

import (
	_ "embed"
	"encoding/json"
	"fmt"
	"slices"
	"strings"
)

type InferenceProvider struct {
	Slug    string `json:"slug"`
	Name    string `json:"name"`
	Country string `json:"country"`
}

//go:embed inference_providers.json
var inferenceProvidersDocument []byte

var inferenceProviders = mustReadInferenceProviders()

func mustReadInferenceProviders() []InferenceProvider {
	var providers []InferenceProvider
	if errorValue := json.Unmarshal(inferenceProvidersDocument, &providers); errorValue != nil {
		panic("modelladder: inference_providers.json is not a list of providers: " + errorValue.Error())
	}
	return providers
}

func InferenceProviders() []InferenceProvider {
	return slices.Clone(inferenceProviders)
}

func InferenceProviderSlugs() []string {
	slugs := make([]string, 0, len(inferenceProviders))
	for _, provider := range inferenceProviders {
		slugs = append(slugs, provider.Slug)
	}
	return slugs
}

type DataPolicy struct {
	RefusesTraining   bool
	ZeroDataRetention bool
}

// https://openrouter.ai/docs/features/provider-routing
// https://openrouter.ai/docs/features/zdr
func RouteWithinDataPolicy(body []byte, policy DataPolicy) ([]byte, error) {
	var document map[string]json.RawMessage
	if json.Unmarshal(body, &document) != nil || document == nil {
		return body, nil
	}
	routing := map[string]json.RawMessage{}
	if asked, isAsked := document["provider"]; isAsked && string(asked) != "null" {
		if errorValue := json.Unmarshal(asked, &routing); errorValue != nil {
			return nil, fmt.Errorf("the model call's provider routing is not an object: %w", errorValue)
		}
	}
	only, errorValue := permittedProviders(routing["only"])
	if errorValue != nil {
		return nil, errorValue
	}
	routing["only"], _ = json.Marshal(only)
	if policy.RefusesTraining {
		routing["data_collection"] = json.RawMessage(`"deny"`)
	}
	if policy.ZeroDataRetention {
		routing["zdr"] = json.RawMessage("true")
	}
	document["provider"], _ = json.Marshal(routing)
	return json.Marshal(document)
}

func permittedProviders(asked json.RawMessage) ([]string, error) {
	if len(asked) == 0 || string(asked) == "null" {
		return InferenceProviderSlugs(), nil
	}
	var askedSlugs []string
	if errorValue := json.Unmarshal(asked, &askedSlugs); errorValue != nil {
		return nil, fmt.Errorf("the model call's provider.only is not a list of provider slugs: %w", errorValue)
	}
	permitted := []string{}
	for _, slug := range askedSlugs {
		if isInferenceProvider(slug) {
			permitted = append(permitted, slug)
		}
	}
	if len(permitted) == 0 {
		return nil, fmt.Errorf("the model call names only providers that may not receive company data (%s); the ones that may are %s", strings.Join(askedSlugs, ", "), strings.Join(InferenceProviderSlugs(), ", "))
	}
	return permitted, nil
}

func isInferenceProvider(slug string) bool {
	provider, _, _ := strings.Cut(strings.ToLower(strings.TrimSpace(slug)), "/")
	return slices.Contains(InferenceProviderSlugs(), provider)
}
