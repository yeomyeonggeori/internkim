package capabilityd

import (
	"context"
	"strings"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

type messageThread struct {
	ChannelID     string `json:"channelID"`
	RootMessageID string `json:"rootMessageID"`
}

func (thread messageThread) isNamed() bool {
	return thread.RootMessageID != ""
}

func (thread messageThread) isIn(channelID string) bool {
	return !thread.isNamed() || thread.ChannelID == strings.TrimSpace(channelID)
}

func (thread messageThread) replyTargetID(platform string) string {
	return strings.Join([]string{platform, thread.ChannelID, thread.RootMessageID}, ":")
}

func (service Service) withThreadResolved(ctx context.Context, request capabilities.ToolInvokeRequest, input platformMessageSendInput) (platformMessageSendInput, platformToolFailure, bool) {
	if input.ReplyToMessageID == "" {
		return input, platformToolFailure{}, false
	}
	message, failure, hasFailure := service.messageNamed(ctx, request.Context, input.ReplyToMessageID)
	if hasFailure {
		return input, failure, true
	}
	input.Thread = threadHolding(message)
	return input, platformToolFailure{}, false
}

func threadHolding(message chatdMessageSearchCandidate) messageThread {
	return messageThread{
		ChannelID:     strings.TrimSpace(message.ChannelID),
		RootMessageID: firstNonEmpty(strings.TrimSpace(message.RootMessageID), strings.TrimSpace(message.MessageID)),
	}
}

func (service Service) withSearchedThreadResolved(ctx context.Context, request capabilities.ToolInvokeRequest, input platformMessageSearchInput) (platformMessageSearchInput, platformToolFailure, bool) {
	if input.ThreadMessageID == "" {
		return input, platformToolFailure{}, false
	}
	message, failure, hasFailure := service.messageNamed(ctx, request.Context, input.ThreadMessageID)
	if hasFailure {
		return input, failure, true
	}
	thread := threadHolding(message)
	if named := input.DeliveryTarget.ChannelID; named != "" && !thread.isIn(named) {
		return input, platformToolStaticFailure("thread_elsewhere", "platform_route",
			"message "+input.ThreadMessageID+" is not in the conversation this names; give threadMessageID without a conversation"), true
	}
	input.Thread = thread
	input.DeliveryTarget.ChannelID = thread.ChannelID
	return input, platformToolFailure{}, false
}

func (service Service) messageNamed(ctx context.Context, toolContext capabilities.ToolInvokeContext, messageID string) (chatdMessageSearchCandidate, platformToolFailure, bool) {
	response, errorValue := service.readMessages(ctx, toolContext, chatdMessageSearchRequest{MessageIDs: []string{messageID}, Queries: []string{}})
	if errorValue != nil {
		return chatdMessageSearchCandidate{}, platformToolFailureForError("message_lookup", "platform_unavailable", errorValue), true
	}
	for _, candidate := range response.Candidates {
		if strings.TrimSpace(candidate.MessageID) == messageID && strings.TrimSpace(candidate.ChannelID) != "" {
			return candidate, platformToolFailure{}, false
		}
	}
	return chatdMessageSearchCandidate{}, platformToolStaticFailure("not_found", "message_lookup",
		"message "+messageID+" does not exist on this platform or was deleted"), true
}

func threadElsewhereFailure(messageID string) platformToolFailure {
	return platformToolStaticFailure("thread_elsewhere", "platform_route",
		"message "+messageID+" is not in the conversation targetType names, so nothing was sent; name the conversation it is in")
}

func (service Service) chatdThreadPostTarget(ctx context.Context, request capabilities.ToolInvokeRequest, input platformMessageSendInput) (chatdMessagePostRequest, capabilities.ToolInvokeResponse, bool) {
	channelID, refusal, isRefused := service.channelTheAgentAnswersIn(ctx, request, input.DeliveryTarget)
	if isRefused {
		return chatdMessagePostRequest{}, refusal, true
	}
	if !input.Thread.isIn(channelID) {
		return chatdMessagePostRequest{}, platformToolErrorResponse(request.ToolName, threadElsewhereFailure(input.ReplyToMessageID)), true
	}
	return chatdMessagePostRequest{ThreadID: input.Thread.replyTargetID(service.companyMessenger())}, capabilities.ToolInvokeResponse{}, false
}

func (service Service) channelTheAgentAnswersIn(ctx context.Context, request capabilities.ToolInvokeRequest, target platformMessageDeliveryTarget) (string, capabilities.ToolInvokeResponse, bool) {
	if target.Type == "directMessage" {
		return firstNonEmpty(strings.TrimSpace(request.Context.ChannelID), buzzReplyTargetChannel(request.Context.ReplyTargetID)), capabilities.ToolInvokeResponse{}, false
	}
	requesterPubkeyHex, errorValue := service.requesterKey(ctx, request.Context)
	if errorValue != nil {
		return "", platformToolErrorResponse(request.ToolName, requesterNotAddressable(request.Context, errorValue)), true
	}
	return service.channelPostedAsTheRequester(ctx, request, requesterPubkeyHex, target)
}
