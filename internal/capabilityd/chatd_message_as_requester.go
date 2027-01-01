package capabilityd

import (
	"context"
	"strings"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

const (
	messageSenderRequester = "requester"
	messageSenderAgent     = "agent"
)

type requesterMessageSent struct {
	ID string `json:"id"`
}

func isPostedAsTheRequester(input platformMessageSendInput) bool {
	return input.Sender == messageSenderRequester && input.DeliveryTarget.Type != "directMessage"
}

func isDirectMessageFromTheRequester(toolContext capabilities.ToolInvokeContext, input platformMessageSendInput) bool {
	return input.Sender != messageSenderAgent &&
		strings.TrimSpace(toolContext.RequesterEmail) != "" &&
		toolContext.OrderedBy != capabilities.OrderedByCompany
}

func (service Service) postChatdMessageAsRequester(ctx context.Context, request capabilities.ToolInvokeRequest, input platformMessageSendInput) (capabilities.ToolInvokeResponse, error) {
	requesterPubkeyHex, errorValue := service.requesterKey(ctx, request.Context)
	if errorValue != nil {
		return platformToolErrorResponse(request.ToolName, requesterNotAddressable(request.Context, errorValue)), nil
	}
	channelID, refusal, isRefused := service.channelPostedAsTheRequester(ctx, request, requesterPubkeyHex, input.DeliveryTarget)
	if isRefused {
		return refusal, nil
	}
	if !input.Thread.isIn(channelID) {
		return platformToolErrorResponse(request.ToolName, threadElsewhereFailure(input.ReplyToMessageID)), nil
	}
	place := messageThread{ChannelID: channelID, RootMessageID: input.Thread.RootMessageID}
	if refusal, isRefused := service.refusalToAnswerForTheRequester(ctx, request, place); isRefused {
		return refusal, nil
	}
	written, refusal, isRefused := service.withMentionsResolved(ctx, request, channelID, input.draft())
	if isRefused {
		return refusal, nil
	}
	fields := map[string]any{"conversationID": channelID, "body": written.Text}
	if written.Mentions != nil {
		fields["mentions"] = written.Mentions
	}
	attachments, failure, hasFailure := service.resolvePlatformMessageAttachments(ctx, request, input.Attachments, keptUnderTheRequester)
	if hasFailure {
		return platformToolErrorResponse(request.ToolName, failure), nil
	}
	if len(attachments) > 0 {
		fields["attachments"] = attachments
	}
	if place.isNamed() {
		fields["parentID"] = place.RootMessageID
	}
	if input.SendID != "" {
		fields["sendID"] = input.SendID
	}
	messageID, failure, hasFailure := service.sendAsTheRequester(ctx, requesterPubkeyHex, fields)
	if hasFailure {
		return platformToolErrorResponse(request.ToolName, failure), nil
	}
	return platformToolSuccessResponse(request.ToolName, "sent", platformMessageSendResult{
		MessageIDs:     []string{messageID},
		DeliveryStatus: "sent",
	})
}

func (service Service) sendAsTheRequester(ctx context.Context, requesterPubkeyHex string, fields map[string]any) (string, platformToolFailure, bool) {
	var sent requesterMessageSent
	if errorValue := service.askChatdAsTheRequester(ctx, "requester.message.send", requesterPubkeyHex, fields, &sent); errorValue != nil {
		return "", platformToolFailureForError("post_create", "platform_unavailable", errorValue), true
	}
	if strings.TrimSpace(sent.ID) == "" {
		return "", platformToolStaticFailure("post_create_failed", "post_create", "chatd did not return a message ID"), true
	}
	return sent.ID, platformToolFailure{}, false
}

func (service Service) channelPostedAsTheRequester(ctx context.Context, request capabilities.ToolInvokeRequest, requesterPubkeyHex string, target platformMessageDeliveryTarget) (string, capabilities.ToolInvokeResponse, bool) {
	switch target.Type {
	case "currentChannel":
		channelID := strings.TrimSpace(request.Context.ChannelID)
		if channelID == "" {
			return "", platformToolErrorResponse(request.ToolName, platformToolStaticFailure("channel_not_available", "context", "current platform channel is not available")), true
		}
		return channelID, capabilities.ToolInvokeResponse{}, false
	case "channel":
		channel, refusal, isRefused := service.requesterChannel(ctx, request, requesterPubkeyHex, firstNonEmpty(target.ChannelID, target.ChannelName))
		return channel.ChannelID, refusal, isRefused
	default:
		return "", platformToolErrorResponse(request.ToolName, platformToolStaticFailure("sender_unsupported", "input_decode",
			"sender=requester posts to a channel, with targetType channel or currentChannel; a reply in this thread goes out under the agent's name, so omit sender")), true
	}
}
