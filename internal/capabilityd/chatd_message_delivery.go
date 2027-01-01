package capabilityd

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
	"github.com/yeomyeonggeori/internkim/internal/runtime/blueclaw"
)

type chatdMessagePostRequest struct {
	ThreadID    string                    `json:"threadID,omitempty"`
	ChannelID   string                    `json:"channelID,omitempty"`
	ChannelName string                    `json:"channelName,omitempty"`
	Message     string                    `json:"message"`
	Attachments []keptMessengerAttachment `json:"attachments,omitempty"`
	Mentions    *messageMentions          `json:"mentions,omitempty"`
	SendID      string                    `json:"sendID,omitempty"`
}

type chatdMessagePostResponse struct {
	MessageID string `json:"messageID"`
	ChannelID string `json:"channelID,omitempty"`
}

// A company runs one messenger and this device is configured with its name. A
// request says which conversation it arrived from, and a request that carries
// no conversation says nothing at all; neither is a choice of where a message
// is delivered, so neither is asked.
func (service Service) companyMessenger() string {
	return strings.TrimSpace(service.Configuration.ChatdPlatform)
}

func (service Service) chatdServesTheMessenger() bool {
	return service.companyMessenger() != "" && strings.TrimSpace(service.Configuration.ChatdEndpoint) != ""
}

func (service Service) invokeChatdPlatformMessageSend(ctx context.Context, request capabilities.ToolInvokeRequest, input platformMessageSendInput) (capabilities.ToolInvokeResponse, error) {
	input, failure, hasFailure := service.withThreadResolved(ctx, request, input)
	if hasFailure {
		return platformToolErrorResponse(request.ToolName, failure), nil
	}
	input.SendID = sendIDOfTheRequester(request.Context, input.SendID)
	if isPostedAsTheRequester(input) {
		return service.postChatdMessageAsRequester(ctx, request, input)
	}
	if input.DeliveryTarget.Type == "directMessage" && !addressesOnlyTheRequester(input.DeliveryTarget) {
		return service.invokeChatdDirectMessageSend(ctx, request, input)
	}
	if input.DeliveryTarget.Type == "directMessage" && !hasArrivedOnAConversation(request.Context) && isDirectMessageFromTheRequester(request.Context, input) {
		return service.invokeChatdMessageToTheAgent(ctx, request, input)
	}
	return service.postChatdMessage(ctx, request, input)
}

func (service Service) postChatdMessage(ctx context.Context, request capabilities.ToolInvokeRequest, input platformMessageSendInput) (capabilities.ToolInvokeResponse, error) {
	postRequest, refusal, isRefused := service.agentPostTarget(ctx, request, input)
	if isRefused {
		return refusal, nil
	}
	postRequest, refusal, isRefused = service.withMessageWritten(ctx, request, input, postRequest)
	if isRefused {
		return refusal, nil
	}
	attachments, failure, hasFailure := service.resolvePlatformMessageAttachments(ctx, request, input.Attachments, keptUnderTheAgent)
	if hasFailure {
		return platformToolErrorResponse(request.ToolName, failure), nil
	}
	postRequest.SendID = input.SendID
	postRequest.Attachments = attachments
	var response chatdMessagePostResponse
	if errorValue := service.chatdRequest(ctx, "message.post", postRequest, &response); errorValue != nil {
		return platformToolErrorResponse(request.ToolName, platformToolFailureForError("post_create", "platform_unavailable", errorValue)), nil
	}
	if strings.TrimSpace(response.MessageID) == "" {
		return platformToolErrorResponse(request.ToolName, platformToolStaticFailure("post_create_failed", "post_create", "chatd did not return a message ID")), nil
	}
	return platformToolSuccessResponse(request.ToolName, "sent", platformMessageSendResult{
		MessageIDs:     []string{response.MessageID},
		DeliveryStatus: "sent",
	})
}

func (service Service) withMessageWritten(ctx context.Context, request capabilities.ToolInvokeRequest, input platformMessageSendInput, postRequest chatdMessagePostRequest) (chatdMessagePostRequest, capabilities.ToolInvokeResponse, bool) {
	postRequest.Message = input.Message
	if !writtenMention.MatchString(input.Message) {
		return postRequest, capabilities.ToolInvokeResponse{}, false
	}
	if postRequest.ThreadID == "" && postRequest.ChannelID == "" {
		channelID, refusal, isRefused := service.channelTheAgentAnswersIn(ctx, request, input.DeliveryTarget)
		if isRefused {
			return postRequest, refusal, true
		}
		postRequest.ChannelID, postRequest.ChannelName = channelID, ""
	}
	written, refusal, isRefused := service.withMentionsResolved(ctx, request, firstNonEmpty(postRequest.ChannelID, buzzReplyTargetChannel(postRequest.ThreadID)), input.draft())
	postRequest.Message, postRequest.Mentions = written.Text, written.Mentions
	return postRequest, refusal, isRefused
}

func (service Service) agentPostTarget(ctx context.Context, request capabilities.ToolInvokeRequest, input platformMessageSendInput) (chatdMessagePostRequest, capabilities.ToolInvokeResponse, bool) {
	postRequest, failure, hasFailure := chatdMessagePostTarget(request.Context, input.DeliveryTarget)
	if hasFailure {
		return chatdMessagePostRequest{}, platformToolErrorResponse(request.ToolName, failure), true
	}
	if input.Thread.isNamed() {
		return service.chatdThreadPostTarget(ctx, request, input)
	}
	return postRequest, capabilities.ToolInvokeResponse{}, false
}

func chatdMessagePostTarget(toolContext capabilities.ToolInvokeContext, target platformMessageDeliveryTarget) (chatdMessagePostRequest, platformToolFailure, bool) {
	if target.Type == "directMessage" && !landsInTheAnsweredConversation(toolContext, target) {
		return chatdMessagePostRequest{}, platformToolStaticFailure("unsupported_target", "platform_route",
			"targetType=directMessage without personHint is the requester's direct conversation, and this request did not arrive there; reply here with targetType=currentThread"), true
	}
	switch target.Type {
	case "currentThread", "directMessage":
		replyTargetID := strings.TrimSpace(toolContext.ReplyTargetID)
		if replyTargetID == "" {
			return chatdMessagePostRequest{}, platformToolStaticFailure("thread_not_available", "context", "current platform thread is not available"), true
		}
		return chatdMessagePostRequest{ThreadID: replyTargetID}, platformToolFailure{}, false
	case "currentChannel":
		channelID := strings.TrimSpace(toolContext.ChannelID)
		if channelID == "" {
			return chatdMessagePostRequest{}, platformToolStaticFailure("channel_not_available", "context", "current platform channel is not available"), true
		}
		return chatdMessagePostRequest{ChannelID: channelID}, platformToolFailure{}, false
	case "channel":
		channelID := strings.TrimSpace(target.ChannelID)
		// The id a model passes is whatever id it last saw, and in a direct
		// conversation that is the conversation's own. A channel post aimed at
		// the room the request came from is not a channel post; asking for the
		// channel's name is what keeps the copy out of the DM.
		if channelID != "" && channelID == strings.TrimSpace(toolContext.ChannelID) && isDirectConversation(toolContext) {
			return chatdMessagePostRequest{}, platformToolStaticFailure("invalid_target", "input_decode",
				"channelID "+channelID+" is this direct conversation, not a channel; name the channel with channelName, or use targetType=currentChannel to reply here"), true
		}
		return chatdMessagePostRequest{
			ChannelID:   channelID,
			ChannelName: strings.TrimSpace(target.ChannelName),
		}, platformToolFailure{}, false
	default:
		return chatdMessagePostRequest{}, platformToolStaticFailure("invalid_target", "input_decode", "delivery target cannot be used for channel posting"), true
	}
}

func (service Service) chatdProviderHealth(ctx context.Context) providerAvailability {
	if !service.chatdServesTheMessenger() {
		return providerAvailability{Reason: "chatd endpoint is not configured"}
	}
	if errorValue := service.pingChatd(ctx); errorValue != nil {
		return providerAvailability{Configured: true, Reason: errorValue.Error()}
	}
	return providerAvailability{Configured: true, Available: true}
}

func (service Service) pingChatd(ctx context.Context) error {
	endpoint := strings.TrimRight(strings.TrimSpace(service.Configuration.ChatdEndpoint), "/")
	httpRequest, errorValue := http.NewRequestWithContext(ctx, http.MethodGet, endpoint+blueclaw.ChatdHealthPath, nil)
	if errorValue != nil {
		return errorValue
	}
	response, errorValue := service.httpClient().Do(httpRequest)
	if errorValue != nil {
		return errorValue
	}
	defer response.Body.Close()
	_, _ = io.Copy(io.Discard, io.LimitReader(response.Body, 1<<20))
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		return fmt.Errorf("chatd health answered %d", response.StatusCode)
	}
	return nil
}

func (service Service) chatdRequest(ctx context.Context, capabilityName string, requestBody any, responseValue any) error {
	endpoint := strings.TrimRight(strings.TrimSpace(service.Configuration.ChatdEndpoint), "/")
	if endpoint == "" {
		return errors.New("chatd endpoint is not configured")
	}
	document, errorValue := json.Marshal(requestBody)
	if errorValue != nil {
		return errorValue
	}
	requestURL := endpoint + "/v1/platform/" + url.PathEscape(service.companyMessenger()) + "/" + capabilityName
	httpRequest, errorValue := http.NewRequestWithContext(ctx, http.MethodPost, requestURL, bytes.NewReader(document))
	if errorValue != nil {
		return errorValue
	}
	httpRequest.Header.Set("Content-Type", "application/json")
	client := service.HTTPClient
	if client == nil {
		client = http.DefaultClient
	}
	response, errorValue := service.asAHostService(client).Do(httpRequest)
	if errorValue != nil {
		return errorValue
	}
	defer response.Body.Close()
	body, errorValue := io.ReadAll(io.LimitReader(response.Body, 1<<20))
	if errorValue != nil {
		return errorValue
	}
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		return chatdRefusalOf(capabilityName, response.StatusCode, body)
	}
	if responseValue == nil {
		return nil
	}
	return json.Unmarshal(body, responseValue)
}

type chatdRefusal struct {
	CapabilityName string
	StatusCode     int
	Body           string
	Reason         string
}

func (refusal chatdRefusal) Error() string {
	return fmt.Sprintf("chatd %s answered %d: %s", refusal.CapabilityName, refusal.StatusCode, refusal.Body)
}

func chatdRefusalOf(capabilityName string, statusCode int, body []byte) chatdRefusal {
	var named struct {
		Reason string `json:"reason"`
	}
	_ = json.Unmarshal(body, &named)
	return chatdRefusal{CapabilityName: capabilityName, StatusCode: statusCode, Body: strings.TrimSpace(string(body)), Reason: named.Reason}
}

// chatd deletes a message as the person who wrote it, which it has been able to
// do since the messenger screen learned to. Only the route from here was
// missing, so the agent was told deletion did not exist on this platform.
func (service Service) invokeChatdPlatformMessageDelete(ctx context.Context, request capabilities.ToolInvokeRequest, messageIDs []string) (capabilities.ToolInvokeResponse, error) {
	change, failure, isRefused := service.messageChangeAskedBy(ctx, request)
	if isRefused {
		return platformToolErrorResponse(request.ToolName, failure), nil
	}
	deletion, errorValue := service.messageDeletionOf(ctx, request.Context, change, messageIDs)
	if errorValue != nil {
		return platformToolErrorResponse(request.ToolName, platformToolFailureForError("message_lookup", "platform_unavailable", errorValue)), nil
	}
	if failure, isRefused := service.messageDeletionRefusal(ctx, request.Context, deletion); isRefused {
		return platformToolErrorResponse(request.ToolName, failure), nil
	}
	deleted := []string{}
	for _, messageID := range deletion.repliesThenRoots() {
		var response map[string]any
		change.MessageID = messageID
		if errorValue := service.chatdRequest(ctx, "message_delete", change, &response); errorValue != nil {
			return platformToolErrorResponse(request.ToolName, deletionStoppedFailure(messageID, errorValue, deleted)), nil
		}
		deleted = append(deleted, messageID)
	}
	return platformToolSuccessResponse(request.ToolName, "deleted", platformMessageDeleteResult{
		MessageIDs:     deletion.everyMessageID(),
		DeliveryStatus: "deleted",
	})
}

func deletionStoppedFailure(messageID string, errorValue error, deleted []string) platformToolFailure {
	alreadyGone := "nothing had been deleted before it"
	if len(deleted) > 0 {
		alreadyGone = "already deleted before it, each with every reply under it: " + strings.Join(deleted, ", ")
	}
	return platformToolStaticFailure("message_delete_failed", "platform_delete", messageID+": "+errorValue.Error()+"; "+alreadyGone)
}

// An edit either rewrites the message whole or names a quoted span of it. For a
// span, the current text comes from the platform's own record of that exact
// message, the span is applied to it, and the whole result is sent, because
// that is the only edit the platform itself has.
func (service Service) invokeChatdPlatformMessageUpdate(ctx context.Context, request capabilities.ToolInvokeRequest, input platformMessageUpdateInput) (capabilities.ToolInvokeResponse, error) {
	messageID := strings.TrimSpace(input.MessageID)
	editedText, failure, hasFailure := service.editedMessageText(ctx, request.Context, messageID, input)
	if hasFailure {
		return platformToolErrorResponse(request.ToolName, failure), nil
	}
	change, failure, isRefused := service.messageChangeAskedBy(ctx, request)
	if isRefused {
		return platformToolErrorResponse(request.ToolName, failure), nil
	}
	edited, response, isRefused := service.withEditedMentions(ctx, request, messageID, editedText)
	if isRefused {
		return response, nil
	}
	attachments, failure, hasFailure := service.resolvePlatformMessageAttachments(ctx, request, input.Attachments, keptUnderTheAgent)
	if hasFailure {
		return platformToolErrorResponse(request.ToolName, failure), nil
	}
	change.MessageID = messageID
	change.Message = edited.Text
	change.Mentions = edited.Mentions
	change.Attachments = attachments
	if errorValue := service.chatdRequest(ctx, "message.edit", change, nil); errorValue != nil {
		return platformToolErrorResponse(request.ToolName, platformToolFailureForError("message_update", "platform_unavailable", errorValue)), nil
	}
	return platformToolSuccessResponse(request.ToolName, "updated", map[string]any{
		"messageID":      messageID,
		"deliveryStatus": "updated",
		"messageUpdated": true,
	})
}

func (service Service) withEditedMentions(ctx context.Context, request capabilities.ToolInvokeRequest, messageID string, editedText string) (mentioningMessage, capabilities.ToolInvokeResponse, bool) {
	if !writtenMention.MatchString(editedText) {
		return mentioningMessage{Text: editedText}, capabilities.ToolInvokeResponse{}, false
	}
	message, failure, hasFailure := service.messageNamed(ctx, request.Context, messageID)
	if hasFailure {
		return mentioningMessage{}, platformToolErrorResponse(request.ToolName, failure), true
	}
	edited, response, isRefused := service.withMentionsResolved(ctx, request, strings.TrimSpace(message.ChannelID), mentioningDraft{Text: editedText, IsSignedByTheAgent: message.AuthoredByAssistant})
	if isRefused {
		return mentioningMessage{}, response, true
	}
	mentions := message.Mentions.joinedBy(*edited.Mentions)
	edited.Mentions = &mentions
	return edited, capabilities.ToolInvokeResponse{}, false
}

func (service Service) editedMessageText(ctx context.Context, toolContext capabilities.ToolInvokeContext, messageID string, input platformMessageUpdateInput) (string, platformToolFailure, bool) {
	if input.Text != nil {
		return *input.Text, platformToolFailure{}, false
	}
	currentText, failure, hasFailure := service.chatdCurrentMessageText(ctx, toolContext, messageID)
	if hasFailure || input.OldText == nil {
		return currentText, failure, hasFailure
	}
	matchCount := strings.Count(currentText, *input.OldText)
	if matchCount != 1 {
		return "", platformMessageEditMatchFailure(matchCount, currentText), true
	}
	return strings.Replace(currentText, *input.OldText, *input.NewText, 1), platformToolFailure{}, false
}

type chatdMessageChange struct {
	ReplyTargetID      string                    `json:"replyTargetID,omitempty"`
	MessageID          string                    `json:"messageID"`
	Message            string                    `json:"message,omitempty"`
	RequesterPubkeyHex string                    `json:"requesterPubkeyHex,omitempty"`
	ReadAsRequester    bool                      `json:"readAsRequester"`
	Attachments        []keptMessengerAttachment `json:"attachments,omitempty"`
	Mentions           *messageMentions          `json:"mentions,omitempty"`
}

func (service Service) messageChangeAskedBy(ctx context.Context, request capabilities.ToolInvokeRequest) (chatdMessageChange, platformToolFailure, bool) {
	requesterPubkeyHex, errorValue := service.requesterKey(ctx, request.Context)
	if errorValue != nil {
		return chatdMessageChange{}, requesterNotAddressable(request.Context, errorValue), true
	}
	replyTargetID := strings.TrimSpace(request.Context.ReplyTargetID)
	if replyTargetID == "" {
		replyTargetID = strings.TrimSpace(request.Context.ConversationID)
	}
	return chatdMessageChange{
		ReplyTargetID:      replyTargetID,
		RequesterPubkeyHex: requesterPubkeyHex,
		ReadAsRequester:    isAskedByTheRequesterThemself(request.Context),
	}, platformToolFailure{}, false
}

// The record an edit reads must be the record message_search answered from: an
// ID search crosses channels and applies later edits, so a post found in one
// channel stays editable from the conversation the request came from.
func (service Service) chatdCurrentMessageText(ctx context.Context, toolContext capabilities.ToolInvokeContext, messageID string) (string, platformToolFailure, bool) {
	message, failure, hasFailure := service.messageNamed(ctx, toolContext, messageID)
	return message.Text, failure, hasFailure
}
