package capabilityd

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"strings"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
	"github.com/yeomyeonggeori/internkim/pkg/capabilityprotocol"
	capabilityschema "github.com/yeomyeonggeori/internkim/pkg/capabilityprotocol/jsonschema"
)

type capabilityToolHandler func(Service, context.Context, capabilities.ToolInvokeRequest) (capabilities.ToolInvokeResponse, error)

// A route says which handler runs a tool. Everything else a caller wants to know
// about that tool - who it reaches, whether it needs the person's own browser -
// is written on the descriptor, where every other reader can see it too.
type capabilityToolRoute struct {
	ToolName string
	Handler  capabilityToolHandler
}

var capabilityToolRoutes = []capabilityToolRoute{
	{ToolName: browserReadToolName, Handler: Service.invokeDeviceBrowserTool},
	{ToolName: browserActToolName, Handler: Service.invokeDeviceBrowserTool},
	{ToolName: browserHandoffToolName, Handler: Service.invokeBrowserHandoffTool},
	{ToolName: desktopReadToolName, Handler: Service.invokeDesktopTool},
	{ToolName: desktopActToolName, Handler: Service.invokeDesktopTool},
	{ToolName: desktopHandoffToolName, Handler: Service.invokeDesktopHandoffTool},
	{ToolName: desktopRunToolName, Handler: Service.invokeDesktopRunTool},
	{ToolName: secretRequestToolName, Handler: Service.invokeSecretRequestTool},
	{ToolName: connectionRequestToolName, Handler: Service.invokeConnectionRequestTool},
	{ToolName: connectionDeleteToolName, Handler: Service.invokeConnectionDeleteTool},
	{ToolName: "web_search", Handler: Service.invokeWebTool},
	{ToolName: "web_fetch", Handler: Service.invokeWebTool},
	{ToolName: fileListToolName, Handler: Service.invokeFileListTool},
	{ToolName: fileDownloadToolName, Handler: Service.invokeFileDownloadTool},
	{ToolName: fileAddToolName, Handler: Service.invokeFileAddTool},
	{ToolName: "document_read", Handler: Service.invokeDocumentReadTool},
	{ToolName: "image_read", Handler: Service.invokeImageReadTool},
	{ToolName: "image_generate", Handler: Service.invokeImageGenerateTool},
	{ToolName: "artifact_review", Handler: Service.invokeArtifactReviewTool},
	{ToolName: "schedule_list", Handler: Service.invokeScheduleTool},
	{ToolName: "schedule_create", Handler: Service.invokeScheduleTool},
	{ToolName: "schedule_update", Handler: Service.invokeScheduleTool},
	{ToolName: "schedule_cancel", Handler: Service.invokeScheduleTool},
	{ToolName: "schedule_delete", Handler: Service.invokeScheduleTool},
	{ToolName: memoryFactListToolName, Handler: Service.invokeMemoryFactListTool},
	{ToolName: memoryFactDeleteToolName, Handler: Service.invokeMemoryFactDeleteTool},
	{ToolName: "task_label_get", Handler: Service.invokeTaskLabelTool},
	{ToolName: "task_draft_get", Handler: Service.invokeTaskDraftTool},
	{ToolName: "company_document_classify", Handler: Service.invokeDataRoomClassification},
	{ToolName: "host_version_get", Handler: Service.invokeHostVersionTool},
	{ToolName: "speech_status_get", Handler: Service.invokeSpeechStatusTool},
	{ToolName: "speech_transcribe", Handler: Service.invokeSpeechTranscribeTool},
	{ToolName: "speech_synthesize", Handler: Service.invokeSpeechSynthesizeTool},
	{ToolName: "host_diagnostics_get", Handler: Service.invokeHostDiagnosticsTool},
	{ToolName: hostUpdateToolName, Handler: Service.invokeHostUpdateTool},
	{ToolName: hostRunContentRequestToolName, Handler: Service.invokeHostRunContentRequestTool},
	{ToolName: hostRunContentDecideToolName, Handler: Service.invokeHostRunContentDecideTool},
	{ToolName: hostRunStopToolName, Handler: Service.invokeHostRunStopTool},
	{ToolName: hostRunListToolName, Handler: Service.invokeHostRunTool},
	{ToolName: hostRunGetToolName, Handler: Service.invokeHostRunTool},
	{ToolName: hostRunRetryToolName, Handler: Service.invokeHostRunTool},
	{ToolName: hostRunDeleteToolName, Handler: Service.invokeHostRunTool},
	{ToolName: hostRunApproveToolName, Handler: Service.invokeHostRunApproveTool},
	{ToolName: hostSessionStopToolName, Handler: Service.invokeHostSessionStopTool},
	{ToolName: hostHandoffListToolName, Handler: Service.invokeHostHandoffListTool},
	{ToolName: hostHandoffUpdateToolName, Handler: Service.invokeHostHandoffUpdateTool},
	{ToolName: pluginAddToolName, Handler: Service.invokePluginAddTool},
	{ToolName: pluginUpdateToolName, Handler: Service.invokePluginUpdateTool},
	{ToolName: pluginDirectoryListToolName, Handler: Service.invokePluginDirectoryListTool},
	{ToolName: "persona_identity_get", Handler: Service.invokePersonaGetTool},
	{ToolName: "persona_identity_update", Handler: Service.invokePersonaUpdateTool},
	{ToolName: "persona_profile_get", Handler: Service.invokePersonaGetTool},
	{ToolName: "persona_profile_update", Handler: Service.invokePersonaUpdateTool},
	{ToolName: "persona_principles_get", Handler: Service.invokePersonaPrinciplesGetTool},
	{ToolName: "persona_principles_update", Handler: Service.invokePersonaPrinciplesUpdateTool},
	{ToolName: "persona_principles_revert", Handler: Service.invokePersonaPrinciplesRevertTool},
	{ToolName: "persona_learning_get", Handler: Service.invokePersonaLearningGetTool},
	{ToolName: "persona_learning_update", Handler: Service.invokePersonaLearningUpdateTool},
	{ToolName: "persona_learned_skill_update", Handler: Service.invokePersonaLearnedSkillUpdateTool},
	{ToolName: personaLearnedSkillGetToolName, Handler: Service.invokePersonaLearnedSkillGetTool},
	{ToolName: personaSkillListToolName, Handler: Service.invokePersonaSkillListTool},
	{ToolName: personMessageDeleteToolName, Handler: Service.invokePersonMessageDeleteTool},
	{ToolName: messageReportedDeleteToolName, Handler: Service.invokeMessageReportedDeleteTool},
	{ToolName: "message_context", Handler: Service.invokePlatformMessageTool},
	{ToolName: "message_search", Handler: Service.invokePlatformMessageTool},
	{ToolName: "message_send", Handler: Service.invokePlatformMessageTool},
	{ToolName: "message_update", Handler: Service.invokePlatformMessageTool},
	{ToolName: "message_delete", Handler: Service.invokePlatformMessageTool},
	{ToolName: messageQuestionAnswerToolName, Handler: Service.invokeMessageQuestionAnswerTool},
	{ToolName: messageAttachmentDownloadToolName, Handler: Service.invokeMessageAttachmentDownloadTool},
	{ToolName: messageReactionAddToolName, Handler: Service.invokeMessageReactionTool},
	{ToolName: messageReactionDeleteToolName, Handler: Service.invokeMessageReactionTool},
	{ToolName: conversationHideToolName, Handler: Service.invokeConversationVisibilityTool},
	{ToolName: conversationRevealToolName, Handler: Service.invokeConversationVisibilityTool},
	{ToolName: conversationListToolName, Handler: Service.invokeConversationListTool},
	{ToolName: conversationMarkToolName, Handler: Service.invokeConversationMarkTool},
	{ToolName: messageInboxListToolName, Handler: Service.invokeMessageInboxListTool},
	{ToolName: messageEmojiListToolName, Handler: Service.invokeMessageEmojiListTool},
	{ToolName: channelListToolName, Handler: Service.invokeChannelListTool},
	{ToolName: channelGetToolName, Handler: Service.invokeChannelGetTool},
	{ToolName: channelAddToolName, Handler: Service.invokeChannelTool},
	{ToolName: channelJoinToolName, Handler: Service.invokeChannelTool},
	{ToolName: channelLeaveToolName, Handler: Service.invokeChannelTool},
	{ToolName: channelDeleteToolName, Handler: Service.invokeChannelTool},
	{ToolName: channelArchiveToolName, Handler: Service.invokeChannelArchiveTool},
	{ToolName: channelRestoreToolName, Handler: Service.invokeChannelArchiveTool},
	{ToolName: channelMemberAddToolName, Handler: Service.invokeChannelTool},
	{ToolName: channelMemberDeleteToolName, Handler: Service.invokeChannelTool},
	{ToolName: channelOwnerAddToolName, Handler: Service.invokeChannelTool},
	{ToolName: channelOwnerUpdateToolName, Handler: Service.invokeChannelTool},
	{ToolName: channelUpdateToolName, Handler: Service.invokeChannelTool},
	{ToolName: "mail_mailbox_list", Handler: Service.invokeMailTool},
	{ToolName: "mail_message_list", Handler: Service.invokeMailTool},
	{ToolName: "mail_message_search", Handler: Service.invokeMailTool},
	{ToolName: "mail_message_read", Handler: Service.invokeMailTool},
	{ToolName: "mail_attachment_read", Handler: Service.invokeMailTool},
	{ToolName: mailAttachmentDownloadToolName, Handler: Service.invokeMailAttachmentDownloadTool},
	{ToolName: "mail_message_send", Handler: Service.invokeMailTool},
	{ToolName: "mail_message_move", Handler: Service.invokeMailTool},
	{ToolName: "mail_message_mark", Handler: Service.invokeMailTool},
	{ToolName: "mail_connection_status", Handler: Service.invokeMailTool},
	{ToolName: "mail_connection_start", Handler: Service.invokeMailTool},
}

var capabilityToolDescriptorsByCanonicalName = buildCapabilityToolDescriptorsByCanonicalName()

type capabilityApprovalFailure struct {
	ErrorCode    string `json:"errorCode"`
	FailureStage string `json:"failureStage"`
	Message      string `json:"message"`
}

func buildCapabilityToolDescriptorsByCanonicalName() map[string]capabilities.Descriptor {
	descriptors := capabilities.DefaultToolDescriptors()
	byCanonicalName := make(map[string]capabilities.Descriptor, len(descriptors))
	for _, descriptor := range descriptors {
		byCanonicalName[descriptor.CanonicalName] = descriptor
	}
	return byCanonicalName
}

func capabilityToolDescriptorFor(toolName string) (capabilities.Descriptor, bool) {
	descriptor, found := capabilityToolDescriptorsByCanonicalName[strings.TrimSpace(toolName)]
	return descriptor, found
}

func capabilityToolRouteFor(toolName string) (capabilityToolRoute, bool) {
	if theRecordAnswers(toolName) {
		return capabilityToolRoute{ToolName: strings.TrimSpace(toolName), Handler: Service.invokeRecordTool}, true
	}
	for _, route := range capabilityToolRoutes {
		if route.matches(toolName) {
			return route, true
		}
	}
	return capabilityToolRoute{}, false
}

func (route capabilityToolRoute) matches(toolName string) bool {
	matchedToolName := route.matchableToolName(toolName)
	if route.ToolName != "" {
		return route.ToolName == matchedToolName
	}
	return false
}

func (route capabilityToolRoute) matchableToolName(toolName string) string {
	return strings.TrimSpace(toolName)
}

func (service Service) capabilityRegistry(_ context.Context) (capabilities.RegistryResponse, error) {
	return capabilities.RegistryResponse{
		ProtocolIdentity:   capabilityprotocol.GeneratedProtocolIdentity(),
		LocalOnly:          service.Configuration.LocalOnly,
		RoutingCandidates:  capabilities.RoutingCandidates(),
		DeviceCapabilities: capabilities.DefaultToolDescriptors(),
	}, nil
}

func (service Service) invokeCapabilityTool(ctx context.Context, toolName string, reader io.Reader) (capabilities.ToolInvokeResponse, error) {
	request, errorValue := decodeToolInvokeRequest(toolName, reader)
	if errorValue != nil {
		return capabilities.ToolInvokeResponse{}, errorValue
	}
	descriptor, hasDescriptor := capabilityToolDescriptorFor(request.ToolName)
	if !hasDescriptor {
		return capabilities.ToolInvokeResponse{}, errors.New("capability tool is not configured: " + request.ToolName)
	}
	request, refusal, isRefused := service.requestWithItsEvidence(ctx, request, descriptor)
	if isRefused {
		return refusal, nil
	}
	if errorValue := capabilityschema.ValidateInput(descriptor.InputSchema, request.Input); errorValue != nil {
		return capabilityInvalidInputResponse(request.ToolName, errorValue), nil
	}
	toolRoute, hasToolRoute := capabilityToolRouteFor(descriptor.CanonicalName)

	if hasToolRoute {
		response, errorValue := service.answerWithinTheRequestedTime(ctx, request, toolRoute.Handler)
		if errorValue != nil {
			return capabilities.ToolInvokeResponse{}, errorValue
		}
		if errorValue := validateContractedCapabilityResponse(descriptor, response, "", ""); errorValue != nil {
			return capabilities.ToolInvokeResponse{}, errorValue
		}
		return response, nil
	}
	return capabilities.ToolInvokeResponse{}, errors.New("capability tool is not configured: " + request.ToolName)
}

func validateContractedCapabilityResponse(descriptor capabilities.Descriptor, response capabilities.ToolInvokeResponse, expectedProvider string, expectedBackend string) error {
	if descriptor.ResultContract == nil || capabilityResponseIsFailure(response) {
		return nil
	}
	if errorValue := validateCapabilityResponseIdentity(descriptor, response, expectedProvider, expectedBackend); errorValue != nil {
		return errorValue
	}
	if errorValue := holdResultToContract(descriptor, response.Result); errorValue != nil {
		return errorValue
	}
	expectedEffects, errorValue := capabilities.ProjectResourceEffects(descriptor.ResultContract, response.Result)
	if errorValue != nil {
		return errorValue
	}
	if !resourceEffectsMatch(expectedEffects, response.Effects) {
		return errors.New("capability result effects do not match the result contract")
	}
	return nil
}

func validateCapabilityResponseIdentity(descriptor capabilities.Descriptor, response capabilities.ToolInvokeResponse, expectedProvider string, expectedBackend string) error {
	if strings.TrimSpace(response.Provider) == "" || strings.TrimSpace(response.SelectedBackend) == "" {
		return errors.New("capability result provider and selectedBackend are required")
	}
	if expectedProvider != "" && strings.TrimSpace(response.Provider) != expectedProvider {
		return fmt.Errorf("capability result provider does not match %s", expectedProvider)
	}
	if expectedBackend != "" && strings.TrimSpace(response.SelectedBackend) != expectedBackend {
		return fmt.Errorf("capability result selectedBackend does not match %s", expectedBackend)
	}
	if strings.TrimSpace(response.ToolName) != descriptor.CanonicalName {
		return errors.New("capability result toolName does not match the invoked operation")
	}
	return nil
}

func capabilityResponseIsFailure(response capabilities.ToolInvokeResponse) bool {
	if response.IsError {
		return true
	}
	switch strings.ToLower(strings.TrimSpace(response.Status)) {
	case "denied", "failed", "error":
		return true
	default:
		return response.Outcome == capabilities.ToolOutcomeFailed || response.Outcome == capabilities.ToolOutcomeDenied
	}
}

func resourceEffectsMatch(expectedEffects []capabilities.ResourceEffect, actualEffects []capabilities.ResourceEffect) bool {
	if len(expectedEffects) != len(actualEffects) {
		return false
	}
	remainingEffects := make(map[capabilities.ResourceEffect]int, len(actualEffects))
	for _, actualEffect := range actualEffects {
		remainingEffects[actualEffect]++
	}
	for _, expectedEffect := range expectedEffects {
		if remainingEffects[expectedEffect] == 0 {
			return false
		}
		remainingEffects[expectedEffect]--
	}
	return true
}

func capabilityInvalidInputResponse(toolName string, errorValue error) capabilities.ToolInvokeResponse {
	return capabilitydFailureResponse(toolName, "invalid_input", "input_schema", errorValue.Error())
}

func capabilitydFailureResponse(toolName string, errorCode string, failureStage string, message string) capabilities.ToolInvokeResponse {
	result, _ := json.Marshal(map[string]string{
		"errorCode":    errorCode,
		"failureStage": failureStage,
		"message":      message,
	})
	return capabilities.ToolInvokeResponse{
		Provider:        "internkim",
		SelectedBackend: "device",
		ToolName:        strings.TrimSpace(toolName),
		Outcome:         capabilities.ToolOutcomeFailed,
		Status:          "error",
		Content:         message,
		IsError:         true,
		Message:         message,
		ErrorCode:       errorCode,
		FailureStage:    failureStage,
		Result:          result,
	}
}

func (service Service) requestWithItsEvidence(ctx context.Context, request capabilities.ToolInvokeRequest, descriptor capabilities.Descriptor) (capabilities.ToolInvokeRequest, capabilities.ToolInvokeResponse, bool) {
	if isADirectCall(request) {
		orderedBy, errorValue := service.redeemDirectCall(ctx, request)
		if errorValue != nil {
			return request, notCarriedOutResponse(request.ToolName, errorValue), true
		}
		request.Context.OrderedBy = orderedBy
		return request, capabilities.ToolInvokeResponse{}, false
	}
	if !descriptor.RequiresApproval {
		return request, capabilities.ToolInvokeResponse{}, false
	}
	if !isCarriedOutOnAHold(request) {
		return request, approvalRequiredResponse(request.ToolName, strings.TrimSpace(request.ToolName)+" requires approval before execution"), true
	}
	if errorValue := service.redeemHeldCall(ctx, request); errorValue != nil {
		return request, notCarriedOutResponse(request.ToolName, errorValue), true
	}
	request.Context.OrderedBy = capabilities.OrderedByHold
	return request, capabilities.ToolInvokeResponse{}, false
}

func notCarriedOutResponse(toolName string, reason error) capabilities.ToolInvokeResponse {
	return approvalRequiredResponse(toolName, strings.TrimSpace(toolName)+" was not carried out: "+reason.Error())
}

func (service Service) refusalUnlessTheLedgerRedeems(ctx context.Context, request capabilities.ToolInvokeRequest) (capabilities.ToolInvokeResponse, bool) {
	errorValue := service.redeemHeldCall(ctx, request)
	if errorValue == nil {
		return capabilities.ToolInvokeResponse{}, false
	}
	return notCarriedOutResponse(request.ToolName, errorValue), true
}

func approvalRequiredResponse(requestedToolName string, message string) capabilities.ToolInvokeResponse {
	toolName := strings.TrimSpace(requestedToolName)
	result, _ := json.Marshal(capabilityApprovalFailure{
		ErrorCode:    "approval_required",
		FailureStage: "authorization",
		Message:      message,
	})
	return capabilities.ToolInvokeResponse{
		Provider:        "internkim",
		SelectedBackend: "device",
		ToolName:        toolName,
		Outcome:         capabilities.ToolOutcomeDenied,
		Status:          "denied",
		Content:         message,
		IsError:         true,
		Message:         message,
		ErrorCode:       "approval_required",
		FailureStage:    "authorization",
		Result:          result,
	}
}

func decodeToolInvokeRequest(toolName string, reader io.Reader) (capabilities.ToolInvokeRequest, error) {
	canonicalToolName := strings.TrimSpace(toolName)
	request := capabilities.ToolInvokeRequest{ToolName: canonicalToolName}
	if reader == nil {
		return request, nil
	}
	document, errorValue := io.ReadAll(reader)
	if errorValue != nil {
		return capabilities.ToolInvokeRequest{}, errorValue
	}
	if len(bytes.TrimSpace(document)) == 0 {
		return request, nil
	}
	if errorValue := json.Unmarshal(document, &request); errorValue != nil {
		return capabilities.ToolInvokeRequest{}, errorValue
	}
	bodyToolName := strings.TrimSpace(request.ToolName)
	if bodyToolName != "" && bodyToolName != canonicalToolName {
		return capabilities.ToolInvokeRequest{}, fmt.Errorf("tool name mismatch: URL operation %q does not match body operation %q", canonicalToolName, bodyToolName)
	}
	request.ToolName = canonicalToolName
	toolContext, errorValue := validateToolInvokeContext(request.Context)
	if errorValue != nil {
		return capabilities.ToolInvokeRequest{}, errorValue
	}
	request.Context = toolContext
	return request, nil
}

func validateToolInvokeContext(toolContext capabilities.ToolInvokeContext) (capabilities.ToolInvokeContext, error) {
	requesterPersonID := strings.TrimSpace(toolContext.RequesterPersonID)
	if requesterPersonID == "" {
		return toolContext, nil
	}
	if !isPlausibleRequesterPersonID(requesterPersonID) {
		return capabilities.ToolInvokeContext{}, errors.New("requesterPersonID is invalid")
	}
	toolContext.RequesterPersonID = requesterPersonID
	return toolContext, nil
}

func isPlausibleRequesterPersonID(requesterPersonID string) bool {
	if len(requesterPersonID) > 128 {
		return false
	}
	if !isRequesterPersonIDAlphanumeric(rune(requesterPersonID[0])) {
		return false
	}
	normalizedRequesterPersonID := strings.ToLower(requesterPersonID)
	switch normalizedRequesterPersonID {
	case "root", "blueclaw", "system", "admin", "unknown":
		return false
	}
	for _, character := range requesterPersonID {
		if isRequesterPersonIDCharacter(character) {
			continue
		}
		return false
	}
	return true
}

func isRequesterPersonIDAlphanumeric(character rune) bool {
	if character >= 'a' && character <= 'z' {
		return true
	}
	if character >= 'A' && character <= 'Z' {
		return true
	}
	return character >= '0' && character <= '9'
}

func isRequesterPersonIDCharacter(character rune) bool {
	if isRequesterPersonIDAlphanumeric(character) {
		return true
	}
	return character == '-' || character == '_' || character == '.'
}

func requesterApprovedThisCall(request capabilities.ToolInvokeRequest) bool {
	return request.Context.OrderedBy != ""
}

func isADirectCall(request capabilities.ToolInvokeRequest) bool {
	return strings.TrimSpace(request.Context.DirectCallID) != ""
}

func isOrderedByTheRequesterDirectly(toolContext capabilities.ToolInvokeContext) bool {
	return toolContext.OrderedBy == capabilities.OrderedByRequester
}

func isCarriedOutOnAHold(request capabilities.ToolInvokeRequest) bool {
	return strings.TrimSpace(request.Context.HoldID) != ""
}

func emptyObjectIfBlank(document json.RawMessage) []byte {
	if len(bytes.TrimSpace(document)) == 0 {
		return []byte("{}")
	}
	return document
}
