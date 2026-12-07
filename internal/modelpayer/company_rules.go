package modelpayer

import (
	"context"
	"fmt"
	"log"
	"net/http"
	"os"
	"slices"
	"strings"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/centralplane"
	"github.com/yeomyeonggeori/internkim/internal/personaldata"
)

const companyRulesReadTimeout = 10 * time.Second

func (router *Router) keepFollowingCompanyRules(ctx context.Context) {
	for {
		router.followCompanyRules()
		router.readingRules.Do(func() { close(router.rulesRead) })
		select {
		case <-ctx.Done():
			return
		case <-time.After(router.configuration.AskEvery):
		}
	}
}

func (router *Router) currentMasker() personaldata.Masker {
	<-router.rulesRead
	router.mutex.RLock()
	defer router.mutex.RUnlock()
	return router.masker
}

func (router *Router) followCompanyRules() {
	if strings.TrimSpace(router.configuration.AppURL) == "" {
		return
	}
	rules, errorValue := router.readCompanyRules()
	if errorValue != nil {
		log.Printf("model_route.company_rules_unread: keeping the rules last read: %v", errorValue)
		return
	}
	router.mutex.Lock()
	defer router.mutex.Unlock()
	if slices.Equal(router.companyRules, rules) {
		return
	}
	masker, refusals := router.masker.WithCompanyRules(rules)
	for _, refusal := range refusals {
		log.Printf("model_route.company_rule_refused: %v", refusal)
	}
	router.masker, router.companyRules = masker, rules
	log.Printf("model_route.company_rules_followed: rules=%d refused=%d", len(rules), len(refusals))
}

func (router *Router) readCompanyRules() ([]personaldata.CompanyRule, error) {
	credential, errorValue := os.ReadFile(router.configuration.CredentialPath)
	if errorValue != nil {
		return nil, fmt.Errorf("reading this computer's credential: %w", errorValue)
	}
	ctx, cancel := context.WithTimeout(context.Background(), companyRulesReadTimeout)
	defer cancel()
	company, _, errorValue := centralplane.FetchCompany(ctx, http.DefaultClient, router.configuration.AppURL, string(credential))
	if errorValue != nil {
		return nil, errorValue
	}
	return maskingRulesOf(company.ModelRules), nil
}

func maskingRulesOf(modelRules []centralplane.ModelRule) []personaldata.CompanyRule {
	rules := []personaldata.CompanyRule{}
	for _, modelRule := range modelRules {
		if modelRule.Matcher == centralplane.ModelRuleMatcherRegex {
			rules = append(rules, personaldata.CompanyRule{Name: modelRule.Name, Pattern: modelRule.Pattern})
		}
	}
	return rules
}
