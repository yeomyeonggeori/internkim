// Package modelpayer sends each model call to whoever pays for it at the moment
// the call starts: OpenRouter with the company's own key, or the model gateway
// the company's web app answers, with this computer's credential. It keeps asking the plane, so a
// changed payer is followed while the services run.
package modelpayer

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/modelladder"
	"github.com/yeomyeonggeori/internkim/internal/personaldata"
)

const (
	askEveryByDefault        = time.Minute
	firstRetryBeforeAnAnswer = time.Second
)

var errNoWebApp = errors.New("the company pays for its models in credits through the model gateway its web app answers, and this computer names no web app (--central-plane-app-url)")

type Configuration struct {
	CentralPlaneURL  string
	AppURL           string
	CompanyKeyPath   string
	CredentialPath   string
	OpenRouterOrigin string
	AskEvery         time.Duration
	FirstRetry       time.Duration
}

type Router struct {
	configuration Configuration
	askAgain      chan struct{}
	rulesRead     chan struct{}
	readingRules  sync.Once

	mutex              sync.RWMutex
	isAnswered         bool
	paysThroughGateway bool
	lastFailure        error
	masker             personaldata.Masker
	companyRules       []personaldata.CompanyRule
	dataPolicy         modelladder.DataPolicy
}

type upstream struct {
	origin         *url.URL
	keyPath        string
	namesRequester bool
}

func NewRouter(configuration Configuration) *Router {
	if configuration.OpenRouterOrigin == "" {
		configuration.OpenRouterOrigin = modelladder.OpenRouterOrigin()
	}
	if configuration.AskEvery <= 0 {
		configuration.AskEvery = askEveryByDefault
	}
	if configuration.FirstRetry <= 0 {
		configuration.FirstRetry = firstRetryBeforeAnAnswer
	}
	return &Router{configuration: configuration, askAgain: make(chan struct{}, 1), rulesRead: make(chan struct{}), masker: personaldata.NewMasker()}
}

// KeepAsking asks the plane who pays now, again every AskEvery, and at once
// after a call was refused for want of credits. Until the first answer, every
// call is refused, so a failed ask is retried after a pause that doubles from
// FirstRetry up to AskEvery.
func (router *Router) KeepAsking(ctx context.Context) {
	go router.keepFollowingCompanyRules(ctx)
	retry := router.configuration.FirstRetry
	for {
		router.ask()
		pause := router.configuration.AskEvery
		if !router.hasAnswer() {
			pause, retry = retry, min(2*retry, router.configuration.AskEvery)
		}
		select {
		case <-ctx.Done():
			return
		case <-router.askAgain:
		case <-time.After(pause):
		}
	}
}

func (router *Router) hasAnswer() bool {
	router.mutex.RLock()
	defer router.mutex.RUnlock()
	return router.isAnswered
}

func (router *Router) ask() {
	reportingTheKey := modelladder.GatewaySaysWhetherTheCompanyKeyIsInUse(router.configuration.CentralPlaneURL, router.configuration.CredentialPath)
	paysThroughGateway, errorValue := modelladder.PaysThroughGateway(router.configuration.CentralPlaneURL, router.configuration.CompanyKeyPath, reportingTheKey)
	router.mutex.Lock()
	defer router.mutex.Unlock()
	if errorValue != nil {
		log.Printf("model_payer.ask_failed: keeping the payer last heard, if any: %v", errorValue)
		router.lastFailure = errorValue
		return
	}
	if !router.isAnswered || router.paysThroughGateway != paysThroughGateway {
		log.Printf("model_payer.followed: pays_through_gateway=%v", paysThroughGateway)
	}
	router.isAnswered, router.paysThroughGateway, router.lastFailure = true, paysThroughGateway, nil
}

func (router *Router) askSoon() {
	select {
	case router.askAgain <- struct{}{}:
	default:
	}
}

func (router *Router) ServeHTTP(responseWriter http.ResponseWriter, request *http.Request) {
	chosen, errorValue := router.currentUpstream()
	if errorValue != nil {
		http.Error(responseWriter, errorValue.Error(), http.StatusServiceUnavailable)
		return
	}
	key, errorValue := readKey(chosen.keyPath)
	if errorValue != nil {
		http.Error(responseWriter, errorValue.Error(), http.StatusServiceUnavailable)
		return
	}
	substitutions, errorValue := router.maskPersonalData(request)
	if errorValue != nil {
		http.Error(responseWriter, errorValue.Error(), http.StatusBadRequest)
		return
	}
	if errorValue := routeWithinDataPolicy(request, router.currentDataPolicy()); errorValue != nil {
		http.Error(responseWriter, errorValue.Error(), http.StatusBadRequest)
		return
	}
	tracedRequest, timing := tracedForTiming(request)
	proxy := &httputil.ReverseProxy{
		Rewrite:       chosen.rewrite(key),
		FlushInterval: -1,
		ModifyResponse: func(response *http.Response) error {
			timing.log(request.URL.Path, response)
			router.askSoonWhenCreditsRunOut(response)
			return restorePersonalData(response, substitutions)
		},
	}
	proxy.ServeHTTP(responseWriter, tracedRequest)
}

func (router *Router) maskPersonalData(request *http.Request) (*personaldata.Substitutions, error) {
	substitutions := personaldata.NewSubstitutions()
	if request.Body == nil {
		return substitutions, nil
	}
	body, errorValue := io.ReadAll(request.Body)
	request.Body.Close()
	if errorValue != nil {
		return nil, fmt.Errorf("reading the model call to mask the personal data it carries: %w", errorValue)
	}
	masked, isJSON := router.currentMasker().MaskJSON(body, substitutions)
	if !isJSON && len(body) > 0 {
		log.Printf("model_route.unmasked_body: path=%s content_type=%q is not JSON, so it leaves unmasked", request.URL.Path, request.Header.Get("Content-Type"))
	}
	if !substitutions.IsEmpty() {
		log.Printf("model_route.masked_personal_data: path=%s %s", request.URL.Path, substitutions.MaskedSummary())
	}
	router.checkWhatMaskingLeft(request.URL.Path, masked)
	request.Body = io.NopCloser(bytes.NewReader(masked))
	request.ContentLength = int64(len(masked))
	return substitutions, nil
}

func routeWithinDataPolicy(request *http.Request, policy modelladder.DataPolicy) error {
	if request.Body == nil {
		return nil
	}
	body, errorValue := io.ReadAll(request.Body)
	request.Body.Close()
	if errorValue != nil {
		return fmt.Errorf("reading the model call to name the providers it may reach: %w", errorValue)
	}
	restricted, errorValue := modelladder.RouteWithinDataPolicy(body, policy)
	if errorValue != nil {
		return errorValue
	}
	request.Body = io.NopCloser(bytes.NewReader(restricted))
	request.ContentLength = int64(len(restricted))
	return nil
}

func restorePersonalData(response *http.Response, substitutions *personaldata.Substitutions) error {
	if substitutions.IsEmpty() {
		return nil
	}
	if encoding := response.Header.Get("Content-Encoding"); encoding != "" {
		log.Printf("model_route.unrestored_answer: content_encoding=%q, so the model's tokens reach the agent as written", encoding)
		return nil
	}
	if strings.HasPrefix(response.Header.Get("Content-Type"), "text/event-stream") {
		response.Body = substitutions.UnmaskingEventStream(response.Body)
		response.Header.Del("Content-Length")
		response.ContentLength = -1
		return nil
	}
	body, errorValue := io.ReadAll(response.Body)
	response.Body.Close()
	if errorValue != nil {
		return fmt.Errorf("reading the model's answer to restore the personal data in it: %w", errorValue)
	}
	restored := substitutions.UnmaskJSON(body)
	log.Printf("model_route.restored_personal_data: %s", substitutions.RestoredSummary())
	response.Body = io.NopCloser(bytes.NewReader(restored))
	response.ContentLength = int64(len(restored))
	response.Header.Set("Content-Length", strconv.Itoa(len(restored)))
	return nil
}

func (router *Router) currentUpstream() (upstream, error) {
	router.mutex.RLock()
	defer router.mutex.RUnlock()
	if !router.isAnswered && router.lastFailure != nil {
		return upstream{}, fmt.Errorf("this computer has not yet learned from the central plane who pays for its models: %w", router.lastFailure)
	}
	if !router.isAnswered {
		return upstream{}, errors.New("this computer is still asking the central plane who pays for its models")
	}
	if router.paysThroughGateway {
		return router.gatewayUpstream()
	}
	return router.upstreamAt(router.configuration.OpenRouterOrigin, router.configuration.CompanyKeyPath, false)
}

func (router *Router) gatewayUpstream() (upstream, error) {
	if strings.TrimSpace(router.configuration.AppURL) == "" {
		return upstream{}, errNoWebApp
	}
	return router.upstreamAt(modelladder.GatewayOrigin(router.configuration.AppURL), router.configuration.CredentialPath, true)
}

func (router *Router) upstreamAt(origin string, keyPath string, namesRequester bool) (upstream, error) {
	parsed, errorValue := url.Parse(origin)
	if errorValue != nil {
		return upstream{}, fmt.Errorf("the model payer's address %q is not a URL: %w", origin, errorValue)
	}
	return upstream{origin: parsed, keyPath: keyPath, namesRequester: namesRequester}, nil
}

func (chosen upstream) rewrite(key string) func(*httputil.ProxyRequest) {
	return func(proxyRequest *httputil.ProxyRequest) {
		proxyRequest.SetURL(chosen.origin)
		proxyRequest.Out.Header.Set("Authorization", "Bearer "+key)
		proxyRequest.Out.Header.Del("Accept-Encoding")
		if !chosen.namesRequester {
			proxyRequest.Out.Header.Del(modelladder.RequesterEmailHeader)
		}
	}
}

func (router *Router) askSoonWhenCreditsRunOut(response *http.Response) error {
	if response.StatusCode == http.StatusPaymentRequired {
		router.askSoon()
	}
	return nil
}

func readKey(path string) (string, error) {
	document, errorValue := os.ReadFile(path)
	if errorValue != nil {
		return "", fmt.Errorf("reading the key the model payer is called with: %w", errorValue)
	}
	key := strings.TrimSpace(string(document))
	if key == "" {
		return "", fmt.Errorf("the key the model payer is called with, at %s, is empty", path)
	}
	return key, nil
}
