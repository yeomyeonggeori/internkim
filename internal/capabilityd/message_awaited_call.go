package capabilityd

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

func (service Service) refusalToAnswerForTheRequester(ctx context.Context, request capabilities.ToolInvokeRequest, thread messageThread) (capabilities.ToolInvokeResponse, bool) {
	permissions := permissionsTheRequesterGave(request)
	if capabilities.ReachesPublicPermission(permissions, capabilities.PublicPermissionDelete) {
		return capabilities.ToolInvokeResponse{}, false
	}
	awaited, errorValue := service.callAwaitingReply(ctx, request.Context.RequesterPersonID, thread)
	if errorValue != nil {
		return platformToolErrorResponse(request.ToolName, platformToolFailureForError("awaited_call", "platform_unavailable", errorValue)), true
	}
	if awaited.MayBeAnsweredWith(permissions) {
		return capabilities.ToolInvokeResponse{}, false
	}
	return platformToolDeniedResponse(request.ToolName, platformToolStaticFailure("requester_answer_required", "authorization", awaited.RefusalToAnswer())), true
}

func permissionsTheRequesterGave(request capabilities.ToolInvokeRequest) []string {
	if !isOrderedByTheRequesterDirectly(request.Context) {
		return nil
	}
	return request.Actor.Scopes
}

func (service Service) refusalToAnswerInTheAgentsConversation(ctx context.Context, request capabilities.ToolInvokeRequest, thread messageThread) (capabilities.ToolInvokeResponse, bool) {
	if thread.isNamed() || capabilities.ReachesPublicPermission(permissionsTheRequesterGave(request), capabilities.PublicPermissionDelete) {
		return service.refusalToAnswerForTheRequester(ctx, request, thread)
	}
	requesterPubkeyHex, errorValue := service.requesterKey(ctx, request.Context)
	if errorValue != nil {
		return platformToolErrorResponse(request.ToolName, requesterNotAddressable(request.Context, errorValue)), true
	}
	agent, refusal, isRefused := service.directMessageCounterpart(ctx, request, "")
	if isRefused {
		return refusal, true
	}
	conversationID, failure, hasFailure := service.directConversationWith(ctx, requesterPubkeyHex, agent)
	if hasFailure && failure.ErrorCode == conversationNotFoundCode {
		return capabilities.ToolInvokeResponse{}, false
	}
	if hasFailure {
		return platformToolErrorResponse(request.ToolName, failure), true
	}
	return service.refusalToAnswerForTheRequester(ctx, request, messageThread{ChannelID: conversationID})
}

func (service Service) callAwaitingReply(ctx context.Context, requesterPersonID string, thread messageThread) (capabilities.AwaitedCall, error) {
	place := capabilities.ReplyPlace{
		RequesterPersonID: requesterPersonID,
		Platform:          service.companyMessenger(),
		ConversationID:    service.companyMessenger() + ":" + thread.ChannelID,
		IsThread:          thread.isNamed(),
	}
	if thread.isNamed() {
		place.ReplyTargetID = thread.replyTargetID(service.companyMessenger())
	}
	document, errorValue := json.Marshal(place)
	if errorValue != nil {
		return capabilities.AwaitedCall{}, errorValue
	}
	ctx, cancel := context.WithTimeout(ctx, heldCallRedemptionTimeout)
	defer cancel()
	ledgerURL := strings.TrimRight(service.Configuration.WithDefaults().BlueclawBaseURL, "/") + capabilities.AwaitedCallPath
	httpRequest, errorValue := http.NewRequestWithContext(ctx, http.MethodPost, ledgerURL, bytes.NewReader(document))
	if errorValue != nil {
		return capabilities.AwaitedCall{}, errorValue
	}
	httpRequest.Header.Set("Content-Type", "application/json")
	response, errorValue := service.httpClient().Do(httpRequest)
	if errorValue != nil {
		return capabilities.AwaitedCall{}, fmt.Errorf("the ledger could not say whether a question waits here: %w", errorValue)
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return capabilities.AwaitedCall{}, fmt.Errorf("the ledger could not say whether a question waits here: %s", refusalReasonOf(response))
	}
	var awaited capabilities.AwaitedCall
	return awaited, json.NewDecoder(response.Body).Decode(&awaited)
}
