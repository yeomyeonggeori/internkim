package personaldata

import (
	"encoding/json"
	"os"
	"regexp"
	"strings"
	"testing"
)

func TestACompanyRuleMatchLeavesAsATokenAndComesBack(t *testing.T) {
	masker, refusals := NewMasker().WithCompanyRules([]CompanyRule{{Name: "프로젝트 코드", Pattern: `PRJ-[0-9]{4}`}})
	if len(refusals) > 0 {
		t.Fatalf("a readable pattern must be taken, refused %v", refusals)
	}
	masked, substitutions := maskedOnce(t, masker, `{"messages":[{"role":"user","content":"PRJ-2041 일정 알려줘"}]}`)
	if strings.Contains(masked, "PRJ-2041") {
		t.Fatalf("what a company rule names must not reach the model, sent %s", masked)
	}
	token := anyToken.FindString(masked)
	if !strings.HasPrefix(token, "{{companyRule:") {
		t.Fatalf("the match must become one company rule token, sent %s", masked)
	}
	restored := string(substitutions.UnmaskJSON([]byte(`["` + token + ` 일정은 다음 주예요"]`)))
	if restored != `["PRJ-2041 일정은 다음 주예요"]` {
		t.Fatalf("the token must come back as the value, got %s", restored)
	}
}

func TestOneCompanyRuleValueIsOneTokenAfterTheRulesAreReadAgain(t *testing.T) {
	masker := NewMasker()
	rules := []CompanyRule{{Name: "code", Pattern: `PRJ-[0-9]{4}`}}
	first, _ := masker.WithCompanyRules(rules)
	second, _ := masker.WithCompanyRules(rules)
	firstMasked, _ := maskedOnce(t, first, `["PRJ-2041"]`)
	secondMasked, _ := maskedOnce(t, second, `["PRJ-2041"]`)
	if firstMasked != secondMasked {
		t.Fatalf("rereading the rules must keep the token so the provider's cache holds, got %s and %s", firstMasked, secondMasked)
	}
}

func TestAPatternThatMatchesNothingVisibleMasksNothing(t *testing.T) {
	masker, _ := NewMasker().WithCompanyRules([]CompanyRule{{Name: "empty", Pattern: `x*`}})
	document := `["안녕하세요"]`
	if masked, substitutions := maskedOnce(t, masker, document); masked != document || !substitutions.IsEmpty() {
		t.Fatalf("an empty match must not become a token, got %s", masked)
	}
}

func TestAnUnreadablePatternIsRefusedByNameAndTheOthersStillMask(t *testing.T) {
	masker, refusals := NewMasker().WithCompanyRules([]CompanyRule{
		{Name: "broken", Pattern: `[unclosed`},
		{Name: "code", Pattern: `PRJ-[0-9]{4}`},
	})
	if len(refusals) != 1 || !strings.Contains(refusals[0].Error(), `"broken"`) {
		t.Fatalf("the unreadable rule must be refused by its name, got %v", refusals)
	}
	if masked, _ := maskedOnce(t, masker, `["PRJ-2041"]`); strings.Contains(masked, "PRJ-2041") {
		t.Fatalf("a readable rule beside an unreadable one must still mask, sent %s", masked)
	}
}

func TestEveryPatternTheWebAppAcceptsCompilesHere(t *testing.T) {
	document, errorValue := os.ReadFile("testdata/company-rule-patterns.json")
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	var fixture struct {
		Accepted []string `json:"accepted"`
	}
	if errorValue := json.Unmarshal(document, &fixture); errorValue != nil {
		t.Fatal(errorValue)
	}
	for _, pattern := range fixture.Accepted {
		if _, errorValue := regexp.Compile(pattern); errorValue != nil {
			t.Errorf("the web app accepts %q, so this computer must read it: %v", pattern, errorValue)
		}
	}
}
