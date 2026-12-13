package llmbackend

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"strings"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
	"github.com/yeomyeonggeori/internkim/internal/modelladder"
)

type OpenRouterBackend struct {
	KeyPath             string
	BaseURL             string
	ModelName           string
	FallbackModelNames  []string
	GatewaySecretPath   string
	GatewaySecretHeader string
	NamesRequester      bool
	ProviderSort        string
	HTTPClient          *http.Client
}

const DefaultActionModelName = modelladder.PrimaryModel

var DefaultOpenRouterActionFallbackModels = modelladder.DegradedModels

func (backend OpenRouterBackend) Name() string { return "openrouter" }

func (backend OpenRouterBackend) Ping(ctx context.Context) error {
	apiKey := readOpenRouterKey(backend.KeyPath)
	if apiKey == "" {
		return errors.New("openrouter api key is not configured")
	}
	if isPlaceholderOpenRouterKey(apiKey) {
		return errors.New("openrouter api key is a simulation placeholder")
	}
	return nil
}

func (backend OpenRouterBackend) CompleteStructured(ctx context.Context, request StructuredRequest) (Response, error) {
	ctx = ContextWithRequesterEmail(ctx, request.Context.RequesterEmail)
	apiKey, errorValue := backend.resolveAPIKey()
	if errorValue != nil {
		return Response{}, errorValue
	}
	modelName := backend.resolveModelName(request.Model)
	if isActionTurnStructuredRequest(request) {
		return backend.completeActionStructured(ctx, apiKey, request, backend.actionModelNames(modelName))
	}
	return answerFromFirstModelAble(ctx, backend.actionModelNames(modelName), func(modelName string) (Response, error) {
		return backend.completeStructuredModel(ctx, apiKey, request, modelName)
	})
}

func answerFromFirstModelAble(ctx context.Context, modelNames []string, complete func(modelName string) (Response, error)) (Response, error) {
	attemptErrors := []error{}
	for _, modelName := range modelNames {
		if errorValue := ctx.Err(); errorValue != nil {
			return Response{}, errors.Join(append(attemptErrors, errorValue)...)
		}
		response, errorValue := complete(modelName)
		if errorValue == nil {
			if len(attemptErrors) > 0 {
				response.UsedFallback = true
				response.FallbackReason = joinedErrors(attemptErrors)
			}
			return response, nil
		}
		log.Printf("completion attempt failed: model=%s error=%v", modelName, truncatedAttemptErrorText(errorValue))
		attemptErrors = append(attemptErrors, fmt.Errorf("%s: %w", modelName, errorValue))
		if contextError := ctx.Err(); contextError != nil {
			return Response{}, errors.Join(append(attemptErrors, contextError)...)
		}
	}
	return Response{}, errors.Join(attemptErrors...)
}

func (backend OpenRouterBackend) completeStructuredModel(ctx context.Context, apiKey string, request StructuredRequest, modelName string) (Response, error) {
	if prefersPromptedStructuredJSON(modelName) {
		return backend.completePromptedJSON(ctx, apiKey, request, modelName)
	}
	response, errorValue := backend.completeJSONSchema(ctx, apiKey, request, modelName)
	if errorValue == nil {
		return response, nil
	}
	if isStructuredOutputLimitError(errorValue) {
		return response, errorValue
	}
	if contextError := ctx.Err(); contextError != nil {
		return Response{}, errors.Join(errorValue, contextError)
	}
	promptedResponse, promptedError := backend.completePromptedJSON(ctx, apiKey, request, modelName)
	if promptedError == nil {
		return promptedResponse, nil
	}
	if isStructuredOutputLimitError(promptedError) {
		return promptedResponse, errors.Join(errorValue, promptedError)
	}
	if isEmptyStructuredContentError(errorValue) && isEmptyStructuredContentError(promptedError) {
		retriedResponse, retryError := backend.completeJSONSchema(ctx, apiKey, request, modelName)
		if retryError == nil {
			log.Printf("structured completion recovered after an empty answer: model=%s schemaName=%s", modelName, request.StructuredOutputSchema.Name)
			return retriedResponse, nil
		}
	}
	return Response{}, errors.New("json schema completion failed: " + errorValue.Error() + "; prompted json fallback failed: " + promptedError.Error())
}

func (backend OpenRouterBackend) completeActionStructured(ctx context.Context, apiKey string, request StructuredRequest, modelNames []string) (Response, error) {
	if len(modelNames) == 1 && prefersPromptedStructuredJSON(modelNames[0]) {
		return backend.completePromptedJSON(ctx, apiKey, request, modelNames[0])
	}
	nativeErrors := []error{}
	for _, modelName := range modelNames {
		response, isHandled, errorValue := backend.completeNativeAction(ctx, apiKey, request, modelName)
		if !isHandled {
			return backend.completeJSONSchema(ctx, apiKey, request, modelName)
		}
		if errorValue == nil {
			log.Printf("action structured completion succeeded: mode=native model=%s", modelName)
			return response, nil
		}
		log.Printf("native action attempt failed; trying next action model: model=%s error=%v", modelName, truncatedAttemptErrorText(errorValue))
		nativeErrors = append(nativeErrors, modelAttemptError(modelName, errorValue))
	}
	fallbackErrors := []error{}
	for _, modelName := range modelNames {
		response, errorValue := backend.completeJSONSchema(ctx, apiKey, request, modelName)
		if errorValue == nil {
			log.Printf("action structured completion succeeded: mode=json-schema model=%s", modelName)
			return response, nil
		}
		log.Printf("json schema action attempt failed; trying next action model: model=%s error=%v", modelName, truncatedAttemptErrorText(errorValue))
		fallbackErrors = append(fallbackErrors, modelAttemptError(modelName, errorValue))
	}
	promptedErrors := []error{}
	for _, modelName := range modelNames {
		response, errorValue := backend.completePromptedJSON(ctx, apiKey, request, modelName)
		if errorValue == nil {
			log.Printf("action structured completion succeeded: mode=prompted-json model=%s", modelName)
			return response, nil
		}
		log.Printf("prompted json action attempt failed; trying next action model: model=%s error=%v", modelName, truncatedAttemptErrorText(errorValue))
		promptedErrors = append(promptedErrors, modelAttemptError(modelName, errorValue))
	}
	return Response{}, nativeActionModelFallbackError(nativeErrors, fallbackErrors, promptedErrors)
}

func (backend OpenRouterBackend) completeNativeAction(ctx context.Context, apiKey string, request StructuredRequest, modelName string) (Response, bool, error) {
	toolSet, isActionSchema, errorValue := nativeActionToolsForSchema(request.StructuredOutputSchema)
	if errorValue != nil || !isActionSchema {
		return Response{}, isActionSchema, errorValue
	}
	document := backend.chatActionDocument(request, modelName, toolSet.Tools, toolSet.NativeSchemaLint)
	response, servingNote, errorValue := backend.streamWithHedge(ctx, apiKey, modelName, request.SessionID, func(ignoredProviders []string) ([]byte, error) {
		document.Provider = backend.providerRoutingIgnoring(request.RequireParameters, ignoredProviders)
		return json.Marshal(document)
	})
	if errorValue != nil {
		return Response{}, true, withNativeSchemaLint(errorValue, document.NativeToolSchemaLint)
	}
	completion, errorValue := nativeActionCompletionFromStream(response, toolSet)
	if errorValue != nil {
		return Response{}, true, errorValue
	}
	return Response{
		Provider:         "openrouter",
		UpstreamProvider: completion.UpstreamProvider,
		Model:            firstNonEmpty(completion.Model, modelName),
		Content:          completion.Content,
		SelectedBackend:  capabilities.LLMBackendRemote,
		ConstraintMode:   ConstraintModeNativeToolCall,
		Usage:            completion.Usage,
		UsedFallback:     servingNote != "",
		FallbackReason:   servingNote,
	}, true, nil
}

func withNativeSchemaLint(errorValue error, lintResult NativeSchemaLintResult) error {
	var slowServing slowServingError
	if lintResult.ToolCount == 0 || errors.As(errorValue, &slowServing) || errors.Is(errorValue, context.Canceled) || errors.Is(errorValue, context.DeadlineExceeded) {
		return errorValue
	}
	return errors.New(strings.TrimSpace(errorValue.Error()) + "; " + NativeSchemaLintDiagnostics(lintResult))
}

func nativeActionCompletionFromStream(response openAIResponseWithUsage, toolSet nativeActionToolSet) (nativeActionCompletion, error) {
	if len(response.Choices) == 0 {
		return nativeActionCompletion{}, errors.New("openrouter response did not include choices")
	}
	for _, toolCall := range response.Choices[0].Message.ToolCalls {
		if toolCall.Type == "" || toolCall.Type == "function" {
			content, errorValue := nativeActionJSON(toolSet, toolCall.Function.Name, toolCall.Function.Arguments)
			return nativeActionCompletion{Content: content, UpstreamProvider: response.Provider, Model: response.Model, Usage: normalizeUsage(response.Usage)}, errorValue
		}
	}
	return nativeActionCompletion{}, errors.New("openrouter chat completion response did not include tool_calls")
}

func (backend OpenRouterBackend) streamWithHedge(ctx context.Context, apiKey string, modelName string, sessionID string, buildRequest func(ignoredProviders []string) ([]byte, error)) (openAIResponseWithUsage, string, error) {
	ignoredProviders := sharedServingRecord.ignoredProviders(modelName)
	firstDocument, errorValue := buildRequest(ignoredProviders)
	if errorValue != nil {
		return openAIResponseWithUsage{}, "", errorValue
	}
	firstContext, cancelFirst := context.WithCancel(ctx)
	defer cancelFirst()
	slowSignal := make(chan slowServingError, 1)
	firstOutcome := make(chan streamOutcome, 1)
	go func() {
		response, streamError := backend.streamCompletion(firstContext, apiKey, firstDocument, modelName, sessionID, slowSignal)
		firstOutcome <- streamOutcome{response: response, errorValue: streamError}
	}()
	select {
	case outcome := <-firstOutcome:
		return outcome.response, "", outcome.errorValue
	case slow := <-slowSignal:
		return backend.raceHedge(ctx, apiKey, modelName, sessionID, buildRequest, append(ignoredProviders, providerSlug(slow.Provider)), slow, firstOutcome, cancelFirst)
	}
}

func (backend OpenRouterBackend) raceHedge(ctx context.Context, apiKey string, modelName string, sessionID string, buildRequest func(ignoredProviders []string) ([]byte, error), ignoredProviders []string, slow slowServingError, firstOutcome <-chan streamOutcome, cancelFirst context.CancelFunc) (openAIResponseWithUsage, string, error) {
	hedgeDocument, errorValue := buildRequest(ignoredProviders)
	if errorValue != nil {
		outcome := <-firstOutcome
		return outcome.response, "", outcome.errorValue
	}
	log.Printf("openrouter serving is slow, hedging without it: model=%s %s", modelName, slow.Error())
	hedgeContext, cancelHedge := context.WithCancel(ctx)
	defer cancelHedge()
	hedgeOutcome := make(chan streamOutcome, 1)
	go func() {
		response, streamError := backend.streamCompletion(hedgeContext, apiKey, hedgeDocument, modelName, sessionID, nil)
		hedgeOutcome <- streamOutcome{response: response, errorValue: streamError}
	}()
	var lastError error
	for remaining := 2; remaining > 0; remaining-- {
		select {
		case outcome := <-firstOutcome:
			if outcome.errorValue == nil {
				return outcome.response, "", nil
			}
			lastError = outcome.errorValue
			firstOutcome = nil
		case outcome := <-hedgeOutcome:
			if outcome.errorValue == nil {
				cancelFirst()
				sharedServingRecord.noteCut(modelName, slow.Provider)
				return outcome.response, slow.Error() + "; the hedged ask answered first", nil
			}
			lastError = outcome.errorValue
			hedgeOutcome = nil
		}
	}
	return openAIResponseWithUsage{}, "", lastError
}

func (backend OpenRouterBackend) completeJSONSchema(ctx context.Context, apiKey string, request StructuredRequest, modelName string) (Response, error) {
	return backend.completeStructuredDocument(ctx, apiKey, backend.buildStructuredRequest(request, modelName), ConstraintModeOpenAIJSONSchema)
}

func (backend OpenRouterBackend) completePromptedJSON(ctx context.Context, apiKey string, request StructuredRequest, modelName string) (Response, error) {
	return backend.completeStructuredDocument(ctx, apiKey, backend.buildPromptedStructuredRequest(request, modelName), ConstraintModePromptedJSON)
}

func (backend OpenRouterBackend) completeStructuredDocument(ctx context.Context, apiKey string, request openRouterRequest, constraintMode string) (Response, error) {
	completion, errorValue := backend.send(ctx, apiKey, request)
	if errorValue != nil {
		return Response{}, errorValue
	}
	if completion.FinishReason == "length" {
		return Response{}, structuredOutputLimitError{ModelName: request.ModelName, Usage: completion.Usage}
	}
	content := normalizeStructuredJSONContent(completion.Content)
	if errorValue := validateStructuredJSONContent(content); errorValue != nil {
		return Response{}, errorValue
	}
	return Response{
		Provider:         "openrouter",
		UpstreamProvider: completion.UpstreamProvider,
		Model:            firstNonEmpty(completion.Model, request.ModelName),
		Content:          content,
		SelectedBackend:  capabilities.LLMBackendRemote,
		ConstraintMode:   constraintMode,
		Usage:            completion.Usage,
		UsedFallback:     completion.ServingNote != "",
		FallbackReason:   completion.ServingNote,
	}, nil
}

func (backend OpenRouterBackend) CompleteText(ctx context.Context, request TextRequest) (Response, error) {
	ctx = ContextWithRequesterEmail(ctx, request.Context.RequesterEmail)
	apiKey, errorValue := backend.resolveAPIKey()
	if errorValue != nil {
		return Response{}, errorValue
	}
	return answerFromFirstModelAble(ctx, backend.actionModelNames(backend.resolveModelName(request.Model)), func(modelName string) (Response, error) {
		return backend.completeTextModel(ctx, apiKey, request, modelName)
	})
}

func (backend OpenRouterBackend) completeTextModel(ctx context.Context, apiKey string, request TextRequest, modelName string) (Response, error) {
	completion, errorValue := backend.send(ctx, apiKey, backend.buildTextRequest(request, modelName))
	if errorValue != nil {
		return Response{}, errorValue
	}
	return Response{
		Provider:         "openrouter",
		UpstreamProvider: completion.UpstreamProvider,
		Model:            firstNonEmpty(completion.Model, modelName),
		Content:          completion.Content,
		SelectedBackend:  capabilities.LLMBackendRemote,
		Usage:            completion.Usage,
		UsedFallback:     completion.ServingNote != "",
		FallbackReason:   completion.ServingNote,
	}, nil
}

func (backend OpenRouterBackend) CompleteChat(ctx context.Context, request ChatRequest) (ChatResponse, error) {
	ctx = ContextWithRequesterEmail(ctx, request.Context.RequesterEmail)
	apiKey, errorValue := backend.resolveAPIKey()
	if errorValue != nil {
		return ChatResponse{}, errorValue
	}
	modelName := backend.resolveModelName(request.Model)
	chatRequest := openAIChatCompletionRequest(modelName, request)
	chatRequest.Models = OfferedModels(modelName)
	chatRequest.PromptCacheKey = promptCacheKeyOf(request.SessionID)
	chatRequest.Reasoning = openAIReasoningFor(request.ReasoningEffort)
	chatRequest.Stream = true
	chatRequest.Usage = &openAIUsageOptions{Include: true}
	response, servingNote, errorValue := backend.streamWithHedge(ctx, apiKey, modelName, request.SessionID, func(ignoredProviders []string) ([]byte, error) {
		chatRequest.Provider = backend.providerRoutingIgnoring(false, ignoredProviders)
		return json.Marshal(chatRequest)
	})
	if errorValue != nil {
		return ChatResponse{}, errorValue
	}
	if len(response.Choices) == 0 {
		return ChatResponse{}, errors.New("openrouter response did not include choices")
	}
	chatResponse := chatResponseFromOpenAI("openrouter", modelName, response)
	chatResponse.UsedFallback = servingNote != ""
	chatResponse.FallbackReason = servingNote
	return chatResponse, nil
}

func (backend OpenRouterBackend) resolveAPIKey() (string, error) {
	apiKey := readOpenRouterKey(backend.KeyPath)
	if apiKey == "" {
		return "", errors.New("openrouter api key is not configured")
	}
	if isPlaceholderOpenRouterKey(apiKey) {
		return "", errors.New("openrouter api key is a simulation placeholder; set OPENROUTER_API_KEY or rerun setup --only openrouter --force")
	}
	return apiKey, nil
}

func (backend OpenRouterBackend) resolveModelName(requestedModel string) string {
	normalized := strings.TrimSpace(requestedModel)
	if normalized == "" || strings.EqualFold(normalized, "default") || isLocalModelReference(normalized) {
		return strings.TrimSpace(backend.ModelName)
	}
	return normalized
}

func (backend OpenRouterBackend) actionModelNames(primaryModelName string) []string {
	candidates := []string{primaryModelName}
	candidates = append(candidates, backend.FallbackModelNames...)
	modelNames := uniqueModelNames(candidates)
	if len(modelNames) == 0 {
		return []string{strings.TrimSpace(primaryModelName)}
	}
	return modelNames
}

func uniqueModelNames(modelNames []string) []string {
	seen := map[string]bool{}
	result := []string{}
	for _, modelName := range modelNames {
		normalized := strings.TrimSpace(modelName)
		if normalized == "" || seen[normalized] {
			continue
		}
		seen[normalized] = true
		result = append(result, normalized)
	}
	return result
}

func prefersPromptedStructuredJSON(modelName string) bool {
	return strings.HasSuffix(strings.ToLower(strings.TrimSpace(modelName)), ":free")
}

type openRouterRequest struct {
	ModelName         string
	SessionID         string
	Document          map[string]any
	RequireParameters bool
	IsAnsweredWhole   bool
}

type openRouterCompletion struct {
	Content          string
	FinishReason     string
	UpstreamProvider string
	Model            string
	Usage            Usage
	ServingNote      string
}

type nativeActionCompletion struct {
	Content          string
	UpstreamProvider string
	Model            string
	Usage            Usage
}

type structuredOutputLimitError struct {
	ModelName string
	Usage     Usage
}

func (failure structuredOutputLimitError) Error() string {
	return fmt.Sprintf("structured response exceeded completion limit: model=%s finish_reason=length completion_tokens=%d reasoning_tokens=%d", failure.ModelName, failure.Usage.CompletionTokens, failure.Usage.ReasoningTokens)
}

func isStructuredOutputLimitError(errorValue error) bool {
	var failure structuredOutputLimitError
	return errors.As(errorValue, &failure)
}

// Response healing only applies to non-streaming requests.
// https://openrouter.ai/docs/features/response-healing
func (backend OpenRouterBackend) send(ctx context.Context, apiKey string, request openRouterRequest) (openRouterCompletion, error) {
	if request.IsAnsweredWhole {
		return backend.sendWhole(ctx, apiKey, request)
	}
	return backend.sendStreamed(ctx, apiKey, request)
}

func (backend OpenRouterBackend) sendStreamed(ctx context.Context, apiKey string, request openRouterRequest) (openRouterCompletion, error) {
	request.Document["stream"] = true
	request.Document["usage"] = openAIUsageOptions{Include: true}
	response, servingNote, errorValue := backend.streamWithHedge(ctx, apiKey, request.ModelName, request.SessionID, func(ignoredProviders []string) ([]byte, error) {
		setProviderRouting(request.Document, backend.providerRoutingIgnoring(request.RequireParameters, ignoredProviders))
		return json.Marshal(request.Document)
	})
	if errorValue != nil {
		return openRouterCompletion{}, errorValue
	}
	completion, errorValue := completionOf(response)
	completion.ServingNote = servingNote
	return completion, errorValue
}

func setProviderRouting(document map[string]any, routing map[string]any) {
	if routing == nil {
		delete(document, "provider")
		return
	}
	document["provider"] = routing
}

func completionOf(response openAIResponseWithUsage) (openRouterCompletion, error) {
	if len(response.Choices) == 0 {
		return openRouterCompletion{}, errors.New("openrouter response did not include choices")
	}
	return openRouterCompletion{
		Content:          response.Choices[0].Message.Content,
		FinishReason:     response.Choices[0].FinishReason,
		UpstreamProvider: response.Provider,
		Model:            response.Model,
		Usage:            normalizeUsage(response.Usage),
	}, nil
}

func (backend OpenRouterBackend) sendWhole(ctx context.Context, apiKey string, request openRouterRequest) (openRouterCompletion, error) {
	request.Document["stream"] = false
	requestDocument, errorValue := json.Marshal(request.Document)
	if errorValue != nil {
		return openRouterCompletion{}, errorValue
	}
	httpRequest, errorValue := http.NewRequestWithContext(ctx, http.MethodPost, backend.BaseURL, bytes.NewReader(requestDocument))
	if errorValue != nil {
		return openRouterCompletion{}, errorValue
	}
	httpRequest.Header.Set("Authorization", "Bearer "+apiKey)
	httpRequest.Header.Set("Content-Type", "application/json")
	setSessionAffinityHeader(httpRequest, request.SessionID)
	backend.setGatewaySecretHeader(httpRequest)
	backend.nameRequester(httpRequest)

	httpResponse, errorValue := backend.HTTPClient.Do(httpRequest)
	if errorValue != nil {
		return openRouterCompletion{}, errorValue
	}
	defer httpResponse.Body.Close()

	responseDocument, errorValue := io.ReadAll(httpResponse.Body)
	if errorValue != nil {
		return openRouterCompletion{}, errors.New("read openrouter response: " + errorValue.Error())
	}
	if httpResponse.StatusCode >= http.StatusBadRequest {
		return openRouterCompletion{}, normalizeProviderError("openrouter", httpResponse.StatusCode, responseDocument)
	}
	if len(bytes.TrimSpace(responseDocument)) == 0 {
		return openRouterCompletion{}, errors.New("openrouter response body was empty")
	}

	var parsed openAIResponseWithUsage
	if errorValue := json.Unmarshal(responseDocument, &parsed); errorValue != nil {
		return openRouterCompletion{}, errorValue
	}
	if failure := providerFailureOf(parsed, request.ModelName); failure != nil {
		return openRouterCompletion{}, failure
	}
	return completionOf(parsed)
}

func (backend OpenRouterBackend) setGatewaySecretHeader(request *http.Request) {
	gatewaySecret := strings.TrimSpace(readOpenRouterKey(backend.GatewaySecretPath))
	if gatewaySecret == "" {
		return
	}
	headerName := strings.TrimSpace(backend.GatewaySecretHeader)
	if headerName == "" {
		headerName = "X-INTERNKIM-GATEWAY-SECRET"
	}
	request.Header.Set(headerName, gatewaySecret)
}

// https://openrouter.ai/docs/features/provider-routing
func (backend OpenRouterBackend) providerRouting(requireParameters bool) map[string]any {
	providerSort := strings.TrimSpace(backend.ProviderSort)
	if providerSort == "" && !requireParameters {
		return nil
	}
	routing := map[string]any{"allow_fallbacks": true}
	if providerSort != "" {
		routing["sort"] = providerSort
	}
	if requireParameters {
		routing["require_parameters"] = true
	}
	return routing
}

func (backend OpenRouterBackend) providerRoutingIgnoring(requireParameters bool, ignoredProviders []string) map[string]any {
	routing := backend.providerRouting(requireParameters)
	if len(ignoredProviders) == 0 {
		return routing
	}
	if routing == nil {
		routing = map[string]any{"allow_fallbacks": true}
	}
	routing["ignore"] = append([]string{}, ignoredProviders...)
	return routing
}

// OfferedModels is what a request for modelName lists as OpenRouter's models,
// or nothing when the ladder has no model after it.
func OfferedModels(modelName string) []string {
	fallbackModels := modelladder.FallbackModels(modelName)
	if len(fallbackModels) == 0 {
		return nil
	}
	return append([]string{modelName}, fallbackModels...)
}

func (backend OpenRouterBackend) applyServingPreferences(document map[string]any, modelName string, requireParameters bool, reasoningEffort string) {
	if offeredModels := OfferedModels(modelName); offeredModels != nil {
		document["models"] = offeredModels
	}
	if routing := backend.providerRouting(requireParameters); routing != nil {
		document["provider"] = routing
	}
	if reasoning := openAIReasoningFor(reasoningEffort); reasoning != nil {
		document["reasoning"] = reasoning
	}
}

func (backend OpenRouterBackend) buildStructuredRequest(request StructuredRequest, modelName string) openRouterRequest {
	document := map[string]any{
		"model":    modelName,
		"messages": openAIMessages(request.Messages),
		"response_format": map[string]any{
			"type": "json_schema",
			"json_schema": map[string]any{
				"name":   request.StructuredOutputSchema.Name,
				"strict": request.StructuredOutputSchema.IsStrictlyEnforced,
				"schema": request.StructuredOutputSchema.Document,
			},
		},
	}
	backend.applyServingPreferences(document, modelName, request.RequireParameters, request.ReasoningEffort)
	addPromptCacheKey(document, request.SessionID)
	addResponseHealing(document, request.EnableResponseHealing)
	addGenerationOptions(document, request.GenerationOptions)
	return openRouterRequest{ModelName: modelName, SessionID: request.SessionID, Document: document, RequireParameters: request.RequireParameters, IsAnsweredWhole: request.EnableResponseHealing}
}

func (backend OpenRouterBackend) buildPromptedStructuredRequest(request StructuredRequest, modelName string) openRouterRequest {
	messages := append([]openAIMessage{}, openAIMessages(request.Messages)...)
	messages = append(messages, openAIMessage{
		Role:    "user",
		Content: promptedStructuredOutputInstruction(request.StructuredOutputSchema),
	})
	document := map[string]any{
		"model":    modelName,
		"messages": messages,
	}
	backend.applyServingPreferences(document, modelName, request.RequireParameters, request.ReasoningEffort)
	addPromptCacheKey(document, request.SessionID)
	addResponseHealing(document, request.EnableResponseHealing)
	addGenerationOptions(document, request.GenerationOptions)
	return openRouterRequest{ModelName: modelName, SessionID: request.SessionID, Document: document, RequireParameters: request.RequireParameters, IsAnsweredWhole: request.EnableResponseHealing}
}

// One id for every call of a task run pins the run to one upstream provider and
// names its cache: OpenRouter reads it from the x-session-id header, and falls
// back to prompt_cache_key when the header is absent
// (https://openrouter.ai/docs/features/prompt-caching).
func setSessionAffinityHeader(request *http.Request, sessionID string) {
	affinityKey := promptCacheKeyOf(sessionID)
	if affinityKey == "" {
		return
	}
	request.Header.Set("X-Session-Id", affinityKey)
}

func addPromptCacheKey(document map[string]any, sessionID string) {
	affinityKey := promptCacheKeyOf(sessionID)
	if affinityKey == "" {
		return
	}
	document["prompt_cache_key"] = affinityKey
}

func promptCacheKeyOf(sessionID string) string {
	return strings.TrimSpace(sessionID)
}

func addResponseHealing(document map[string]any, isEnabled bool) {
	if !isEnabled {
		return
	}
	document["plugins"] = []map[string]string{{"id": "response-healing"}}
}

func addServerTools(document map[string]any, serverTools []ServerTool) {
	if len(serverTools) == 0 {
		return
	}
	document["tools"] = serverTools
}

func promptedStructuredOutputInstruction(schema StructuredOutputSchema) string {
	schemaName := strings.TrimSpace(schema.Name)
	if schemaName == "" {
		schemaName = "structured_output"
	}
	schemaDocument := strings.TrimSpace(string(schema.Document))
	if schemaDocument == "" {
		return "Return only valid JSON for " + schemaName + ". Do not use Markdown or explanatory text."
	}
	return "Return only one valid JSON object for " + schemaName + ". Do not use Markdown or explanatory text. The JSON must satisfy this schema:\n" + schemaDocument
}

func normalizeStructuredJSONContent(content string) string {
	trimmedContent := strings.TrimSpace(content)
	if json.Valid([]byte(trimmedContent)) {
		return trimmedContent
	}
	fencedContent, hasFencedContent := fencedJSONContent(trimmedContent)
	if hasFencedContent && json.Valid([]byte(fencedContent)) {
		return fencedContent
	}
	return content
}

var errEmptyStructuredContent = errors.New("structured response content was empty")

func isEmptyStructuredContentError(errorValue error) bool {
	return errors.Is(errorValue, errEmptyStructuredContent)
}

func validateStructuredJSONContent(content string) error {
	trimmedContent := strings.TrimSpace(content)
	if trimmedContent == "" {
		return errEmptyStructuredContent
	}
	if !json.Valid([]byte(trimmedContent)) {
		return errors.New("structured response content was not valid json")
	}
	return nil
}

func fencedJSONContent(content string) (string, bool) {
	if !strings.HasPrefix(content, "```") {
		return "", false
	}
	lines := strings.Split(content, "\n")
	if len(lines) < 3 {
		return "", false
	}
	if !strings.HasPrefix(strings.TrimSpace(lines[len(lines)-1]), "```") {
		return "", false
	}
	return strings.TrimSpace(strings.Join(lines[1:len(lines)-1], "\n")), true
}

func (backend OpenRouterBackend) chatActionDocument(request StructuredRequest, modelName string, tools []nativeActionTool, lintResults ...NativeSchemaLintResult) openAIRequest {
	document := openAIActionToolRequest(modelName, request.Messages, tools, generationOptionsValue(request.GenerationOptions), lintResults...)
	document.Models = OfferedModels(modelName)
	document.PromptCacheKey = promptCacheKeyOf(request.SessionID)
	document.Provider = backend.providerRouting(request.RequireParameters)
	document.Reasoning = openAIReasoningFor(request.ReasoningEffort)
	document.Stream = true
	document.Usage = &openAIUsageOptions{Include: true}
	return document
}

func (backend OpenRouterBackend) buildChatActionRequest(request StructuredRequest, modelName string, tools []nativeActionTool, lintResults ...NativeSchemaLintResult) ([]byte, NativeSchemaLintResult, error) {
	document := backend.chatActionDocument(request, modelName, tools, lintResults...)
	content, errorValue := json.Marshal(document)
	return content, document.NativeToolSchemaLint, errorValue
}

func (backend OpenRouterBackend) buildTextRequest(request TextRequest, modelName string) openRouterRequest {
	document := map[string]any{
		"model":    modelName,
		"messages": openAIMessages(request.Messages),
	}
	backend.applyServingPreferences(document, modelName, request.RequireParameters, request.ReasoningEffort)
	addPromptCacheKey(document, request.SessionID)
	addResponseHealing(document, request.EnableResponseHealing)
	addServerTools(document, request.ServerTools)
	return openRouterRequest{ModelName: modelName, SessionID: request.SessionID, Document: document, RequireParameters: request.RequireParameters, IsAnsweredWhole: request.EnableResponseHealing || len(request.ServerTools) > 0}
}

func addGenerationOptions(document map[string]any, options *GenerationOptions) {
	if options == nil {
		return
	}
	if options.Seed != nil {
		document["seed"] = *options.Seed
	}
	if options.Temperature != nil {
		document["temperature"] = *options.Temperature
	}
	if options.MaxTokens != nil {
		document["max_tokens"] = *options.MaxTokens
	}
}

func generationOptionsValue(options *GenerationOptions) GenerationOptions {
	if options == nil {
		return GenerationOptions{}
	}
	return *options
}

func readOpenRouterKey(path string) string {
	document, errorValue := os.ReadFile(path)
	if errorValue != nil {
		return ""
	}
	value := strings.TrimSpace(string(document))
	return strings.TrimPrefix(value, "OPENROUTER_API_KEY=")
}

func isPlaceholderOpenRouterKey(value string) bool {
	normalized := strings.ToLower(strings.TrimSpace(value))
	return strings.Contains(normalized, "internkim-simulation-openrouter-api-key") ||
		strings.Contains(normalized, "simulation-openrouter")
}

func isLocalModelReference(modelName string) bool {
	normalized := strings.ToLower(strings.TrimSpace(modelName))
	return strings.HasPrefix(normalized, "local/")
}

func (backend OpenRouterBackend) ContextWindowTokensForModel(modelName string) int64 {
	if tokens := sharedOpenRouterModelCatalog.contextWindowTokens(backend.modelsURL(), backend.HTTPClient, readOpenRouterKey(backend.KeyPath), backend.resolveModelName(modelName)); tokens > 0 {
		return tokens
	}
	return DefaultContextWindowTokens
}

func (backend OpenRouterBackend) modelsURL() string {
	baseURL := strings.TrimSpace(backend.BaseURL)
	if index := strings.Index(baseURL, "/chat/completions"); index > 0 {
		return baseURL[:index] + "/models"
	}
	return "https://openrouter.ai/api/v1/models"
}
