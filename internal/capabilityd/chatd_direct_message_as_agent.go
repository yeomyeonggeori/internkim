package capabilityd

import (
	"context"
	"errors"
	"strings"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

var errDirectMessageBlocked = errors.New("these two people have blocked 1:1 messages between them")

type directoryBuzzKeyRequest struct {
	Email       string `json:"email"`
	WritingFrom string `json:"writingFrom,omitempty"`
}

type chatdOpenedDirectMessage struct {
	ConversationID string `json:"conversationID"`
	ReplyTargetID  string `json:"replyTargetID"`
}

func (service Service) postChatdDirectMessageAsTheAgent(ctx context.Context, request capabilities.ToolInvokeRequest, recipient directoryPerson, input platformMessageSendInput, attachments []keptMessengerAttachment) (string, platformDMFailure, bool) {
	threadID, failure, hasFailure := service.agentDirectMessageThread(ctx, request.Context, recipient, input)
	if hasFailure {
		return "", failure, true
	}
	var posted chatdMessagePostResponse
	postRequest := chatdMessagePostRequest{ThreadID: threadID, Message: input.Message, Attachments: attachments, SendID: input.SendID}
	if errorValue := service.chatdRequest(ctx, "message.post", postRequest, &posted); errorValue != nil {
		return "", platformDMFailureForError("message_send", "operation_failed", errorValue, false), true
	}
	if strings.TrimSpace(posted.MessageID) == "" {
		return "", platformDMStaticFailure("post_create_failed", "message_send", "chatd did not return a message ID"), true
	}
	return posted.MessageID, platformDMFailure{}, false
}

func (service Service) agentDirectMessageThread(ctx context.Context, toolContext capabilities.ToolInvokeContext, recipient directoryPerson, input platformMessageSendInput) (string, platformDMFailure, bool) {
	requesterEmail := strings.ToLower(strings.TrimSpace(toolContext.RequesterEmail))
	recipientEmail := strings.ToLower(strings.TrimSpace(recipient.Email))
	pubkeyHex, errorValue := service.askDirectoryForBuzzKey(ctx, directoryBuzzKeyRequest{Email: recipientEmail, WritingFrom: requesterEmail})
	if errors.Is(errorValue, errDirectMessageBlocked) {
		return "", blockedDirectMessageFailure(requesterEmail, recipientEmail), true
	}
	if errorValue != nil {
		return "", platformDMUnavailableFailure(errorValue), true
	}
	var opened chatdOpenedDirectMessage
	if errorValue := service.chatdRequest(ctx, "dm.open", map[string]string{"externalUserID": pubkeyHex}, &opened); errorValue != nil {
		return "", platformDMFailureForError("message_send", "operation_failed", errorValue, false), true
	}
	if strings.TrimSpace(opened.ReplyTargetID) == "" {
		return "", platformDMStaticFailure("post_create_failed", "message_send", "chatd did not open a direct conversation"), true
	}
	if !input.Thread.isIn(buzzReplyTargetChannel(opened.ReplyTargetID)) {
		elsewhere := threadElsewhereFailure(input.ReplyToMessageID)
		return "", platformDMStaticFailure(elsewhere.ErrorCode, elsewhere.FailureStage, elsewhere.Message), true
	}
	if input.Thread.isNamed() {
		return input.Thread.replyTargetID(service.companyMessenger()), platformDMFailure{}, false
	}
	return opened.ReplyTargetID, platformDMFailure{}, false
}
