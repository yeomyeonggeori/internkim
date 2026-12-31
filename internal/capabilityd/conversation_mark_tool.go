package capabilityd

import (
	"context"
	"encoding/json"
	"strings"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

const conversationMarkToolName = "conversation_mark"

type conversationMarkInput struct {
	ConversationID string `json:"conversationID"`
	ChannelName    string `json:"channelName"`
	PersonHint     string `json:"personHint"`
	MessageID      string `json:"messageID"`
}

type conversationMarkResult struct {
	ConversationID string `json:"conversationID"`
	IsRead         bool   `json:"isRead"`
}

func (service Service) invokeConversationMarkTool(ctx context.Context, request capabilities.ToolInvokeRequest) (capabilities.ToolInvokeResponse, error) {
	if response, isDenied := service.authorizePlatformMessageTool(ctx, request); isDenied {
		return response, nil
	}
	var input conversationMarkInput
	if errorValue := json.Unmarshal(request.Input, &input); errorValue != nil {
		return platformToolErrorResponse(request.ToolName, platformToolStaticFailure("invalid_input", "input_decode", errorValue.Error())), nil
	}
	input = input.trimmed()
	if input.namedCount() != 1 {
		return platformToolErrorResponse(request.ToolName, platformToolStaticFailure("invalid_input", "input_decode",
			"name one of conversationID, channelName, personHint and messageID")), nil
	}
	read, response, isRefused := service.requestedReadOf(ctx, request, input)
	if isRefused {
		return response, nil
	}
	if errorValue := service.markReadThroughTheRelay(ctx, read); errorValue != nil {
		return platformToolErrorResponse(request.ToolName, platformToolFailureForError("conversation_mark", "conversation_mark_refused", errorValue)), nil
	}
	return platformToolSuccessResponse(request.ToolName, "updated", conversationMarkResult{ConversationID: read.ConversationID, IsRead: true})
}

func (input conversationMarkInput) trimmed() conversationMarkInput {
	return conversationMarkInput{
		ConversationID: strings.TrimSpace(input.ConversationID),
		ChannelName:    strings.TrimSpace(input.ChannelName),
		PersonHint:     strings.TrimSpace(input.PersonHint),
		MessageID:      strings.TrimSpace(input.MessageID),
	}
}

func (input conversationMarkInput) namedCount() int {
	count := 0
	for _, named := range []string{input.ConversationID, input.ChannelName, input.PersonHint, input.MessageID} {
		if named != "" {
			count++
		}
	}
	return count
}

func (service Service) requestedReadOf(ctx context.Context, request capabilities.ToolInvokeRequest, input conversationMarkInput) (relayRequestedRead, capabilities.ToolInvokeResponse, bool) {
	read := relayRequestedRead{Requester: request.Context.RequesterEmail}
	if input.MessageID != "" {
		message, failure, hasFailure := service.messageNamed(ctx, request.Context, input.MessageID)
		if hasFailure {
			return read, platformToolErrorResponse(request.ToolName, failure), true
		}
		read.ConversationID = strings.TrimSpace(message.ChannelID)
		read.MessageID = input.MessageID
		read.ThreadMessageID = strings.TrimSpace(message.RootMessageID)
		return read, capabilities.ToolInvokeResponse{}, false
	}
	requesterPubkeyHex, response, isRefused := service.requesterMessengerKey(ctx, request)
	if isRefused {
		return read, response, true
	}
	read.ConversationID, response, isRefused = service.conversationToRead(ctx, request, requesterPubkeyHex, input)
	return read, response, isRefused
}

func (service Service) conversationToRead(ctx context.Context, request capabilities.ToolInvokeRequest, requesterPubkeyHex string, input conversationMarkInput) (string, capabilities.ToolInvokeResponse, bool) {
	if input.ChannelName != "" {
		channel, response, isRefused := service.requesterChannel(ctx, request, requesterPubkeyHex, input.ChannelName)
		return channel.ChannelID, response, isRefused
	}
	if input.PersonHint != "" {
		counterpart, response, isRefused := service.messengerPersonNamed(ctx, request, input.PersonHint)
		if isRefused {
			return "", response, true
		}
		conversationID, failure, hasFailure := service.directConversationWith(ctx, requesterPubkeyHex, counterpart)
		if hasFailure {
			return "", platformToolErrorResponse(request.ToolName, failure), true
		}
		return conversationID, capabilities.ToolInvokeResponse{}, false
	}
	answered, errorValue := service.requesterConversations(ctx, requesterPubkeyHex)
	if errorValue != nil {
		return "", platformToolErrorResponse(request.ToolName, platformToolFailureForError("conversation_resolve", "platform_unavailable", errorValue)), true
	}
	if _, isTheirs := answered.withID(input.ConversationID); !isTheirs {
		return "", platformToolErrorResponse(request.ToolName, platformToolStaticFailure(conversationNotFoundCode, "conversation_resolve",
			"the requester is in no conversation with the ID "+input.ConversationID+"; conversation_list names the ones they are in")), true
	}
	return input.ConversationID, capabilities.ToolInvokeResponse{}, false
}
