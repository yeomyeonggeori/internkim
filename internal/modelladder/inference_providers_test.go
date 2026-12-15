package modelladder

import (
	"bytes"
	"encoding/json"
	"regexp"
	"slices"
	"testing"
)

func TestInferenceProvidersNameEachProviderOnceWithItsCountry(t *testing.T) {
	countryCode := regexp.MustCompile(`^[A-Z]{2}$`)
	slug := regexp.MustCompile(`^[a-z0-9-]+$`)
	seen := map[string]bool{}
	for _, provider := range InferenceProviders() {
		if !slug.MatchString(provider.Slug) || provider.Name == "" || !countryCode.MatchString(provider.Country) {
			t.Errorf("provider %+v needs an OpenRouter slug, a name and an ISO 3166 country code", provider)
		}
		if seen[provider.Slug] {
			t.Errorf("provider %s is listed twice", provider.Slug)
		}
		seen[provider.Slug] = true
	}
	if len(seen) == 0 {
		t.Fatal("inference_providers.json names no provider, so every model call would be refused")
	}
}

func TestRouteWithinDataPolicyNamesEveryProviderWhenTheCallNamesNone(t *testing.T) {
	restricted := restrictedDocument(t, `{"model":"meta/muse-ember","provider":{"sort":"throughput","ignore":["slow-host"]},"max_tokens":5}`)

	routing := restricted["provider"].(map[string]any)
	if routing["sort"] != "throughput" || !slices.Equal(stringsOf(routing["ignore"]), []string{"slow-host"}) {
		t.Fatalf("the call's own routing was lost: %v", routing)
	}
	if !slices.Equal(stringsOf(routing["only"]), InferenceProviderSlugs()) {
		t.Fatalf("only = %v, want every listed provider", routing["only"])
	}
	if restricted["max_tokens"] != json.Number("5") {
		t.Fatalf("the rest of the call changed: %v", restricted)
	}
}

func TestRouteWithinDataPolicyKeepsOnlyTheListedProvidersTheCallNames(t *testing.T) {
	restricted := restrictedDocument(t, `{"model":"z-ai/glm-5.3-flash","provider":{"only":["deepinfra/fp8","unlisted-host","KT"]}}`)

	only := stringsOf(restricted["provider"].(map[string]any)["only"])
	if !slices.Equal(only, []string{"deepinfra/fp8", "KT"}) {
		t.Fatalf("only = %v, want the listed providers the call named", only)
	}
}

func TestRouteWithinDataPolicyRefusesACallNamingOnlyUnlistedProviders(t *testing.T) {
	if _, errorValue := RouteWithinDataPolicy([]byte(`{"model":"x","provider":{"only":["unlisted-host"]}}`), DataPolicy{}); errorValue == nil {
		t.Fatal("a call that names only unlisted providers was let through")
	}
}

func TestRouteWithinDataPolicyLeavesABodyThatIsNoObjectAlone(t *testing.T) {
	for _, body := range []string{"", "null", "[1]", "not json"} {
		restricted, errorValue := RouteWithinDataPolicy([]byte(body), DataPolicy{})
		if errorValue != nil || string(restricted) != body {
			t.Errorf("body %q became %q (%v)", body, restricted, errorValue)
		}
	}
}

func TestRouteWithinDataPolicyRefusesTrainingAndAsksForZeroRetentionWhenTheCompanyDoes(t *testing.T) {
	routing := routedDocument(t, `{"model":"x","provider":{"data_collection":"allow"}}`, DataPolicy{RefusesTraining: true, ZeroDataRetention: true})["provider"].(map[string]any)
	if routing["data_collection"] != "deny" || routing["zdr"] != true {
		t.Fatalf("routing = %v, want data_collection deny and zdr true", routing)
	}
}

func TestRouteWithinDataPolicyLeavesTheCallsOwnChoiceWhenTheCompanyAsksNothing(t *testing.T) {
	routing := routedDocument(t, `{"model":"x","provider":{"data_collection":"allow"}}`, DataPolicy{})["provider"].(map[string]any)
	if routing["data_collection"] != "allow" || routing["zdr"] != nil {
		t.Fatalf("routing = %v, want the call's own data_collection and no zdr", routing)
	}
}

func restrictedDocument(t *testing.T, body string) map[string]any {
	return routedDocument(t, body, DataPolicy{})
}

func routedDocument(t *testing.T, body string, policy DataPolicy) map[string]any {
	t.Helper()
	restricted, errorValue := RouteWithinDataPolicy([]byte(body), policy)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	decoder := json.NewDecoder(bytes.NewReader(restricted))
	decoder.UseNumber()
	document := map[string]any{}
	if errorValue := decoder.Decode(&document); errorValue != nil {
		t.Fatal(errorValue)
	}
	return document
}

func stringsOf(value any) []string {
	items, _ := value.([]any)
	strings := []string{}
	for _, item := range items {
		text, _ := item.(string)
		strings = append(strings, text)
	}
	return strings
}
