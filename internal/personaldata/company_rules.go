package personaldata

import (
	"fmt"
	"regexp"
	"strings"
)

const companyRuleKindName = "companyRule"

type CompanyRule struct {
	Name    string
	Pattern string
}

func (masker Masker) WithCompanyRules(rules []CompanyRule) (Masker, []error) {
	readable, refusals := readablePatternsOf(rules)
	masker.companyRuleKinds = nil
	if len(readable) > 0 {
		combined := regexp.MustCompile("(?:" + strings.Join(readable, ")|(?:") + ")")
		masker.companyRuleKinds = []kind{{name: companyRuleKindName, pattern: combined, isValid: isNotEmpty, identity: itself}}
	}
	return masker, refusals
}

func readablePatternsOf(rules []CompanyRule) ([]string, []error) {
	readable := make([]string, 0, len(rules))
	var refusals []error
	for _, rule := range rules {
		if _, errorValue := regexp.Compile(rule.Pattern); errorValue != nil {
			refusals = append(refusals, fmt.Errorf("company rule %q has a pattern this computer cannot read: %w", rule.Name, errorValue))
			continue
		}
		readable = append(readable, rule.Pattern)
	}
	return readable, refusals
}

func isNotEmpty(match string) bool { return match != "" }
