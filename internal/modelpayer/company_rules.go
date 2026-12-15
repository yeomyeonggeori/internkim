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
	"github.com/yeomyeonggeori/internkim/internal/modelladder"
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

func (router *Router) currentDataPolicy() modelladder.DataPolicy {
	<-router.rulesRead
	router.mutex.RLock()
	defer router.mutex.RUnlock()
	return router.dataPolicy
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
	company, errorValue := router.readCompany()
	if errorValue != nil {
		log.Printf("model_route.company_rules_unread: keeping the rules last read: %v", errorValue)
		return
	}
	router.mutex.Lock()
	defer router.mutex.Unlock()
	router.followDataPolicy(company.ModelData)
	rules := maskingRulesOf(company.ModelRules)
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

func (router *Router) followDataPolicy(policy *centralplane.ModelDataPolicy) {
	if policy == nil {
		return
	}
	followed := modelladder.DataPolicy{RefusesTraining: policy.RefusesTraining, ZeroDataRetention: policy.ZeroDataRetention}
	if followed != router.dataPolicy {
		log.Printf("model_route.data_policy_followed: refuses_training=%v zero_data_retention=%v", followed.RefusesTraining, followed.ZeroDataRetention)
	}
	router.dataPolicy = followed
}

func (router *Router) readCompany() (centralplane.Company, error) {
	credential, errorValue := os.ReadFile(router.configuration.CredentialPath)
	if errorValue != nil {
		return centralplane.Company{}, fmt.Errorf("reading this computer's credential: %w", errorValue)
	}
	ctx, cancel := context.WithTimeout(context.Background(), companyRulesReadTimeout)
	defer cancel()
	company, _, errorValue := centralplane.FetchCompany(ctx, http.DefaultClient, router.configuration.AppURL, string(credential))
	return company, errorValue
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
