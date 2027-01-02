package capabilityd

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

const (
	messageInboxListToolName = "message_inbox_list"
	messageInboxDefaultLimit = 30
	messageInboxMaximumLimit = 50
)

type messageInboxInput struct {
	UnreadOnly             bool     `json:"unreadOnly"`
	ExcludeConversationIDs []string `json:"excludeConversationIDs"`
	Limit                  int      `json:"limit"`
	Cursor                 string   `json:"cursor"`
}

type messageInboxPosition struct {
	Until          string   `json:"until"`
	SeenMessageIDs []string `json:"seenMessageIDs"`
}

type chatdInboxItem struct {
	Reason   string `json:"reason"`
	IsUnread bool   `json:"isUnread"`
	Message  struct {
		ID               string                       `json:"id"`
		ConversationID   string                       `json:"conversationID"`
		ParentID         string                       `json:"parentID"`
		AuthorExternalID string                       `json:"authorExternalID"`
		Body             string                       `json:"body"`
		PostedAt         string                       `json:"postedAt"`
		Attachments      []requesterMessageAttachment `json:"attachments"`
		Webhook          *messageWebhook              `json:"webhook"`
	} `json:"message"`
}

type chatdInbox struct {
	AgentExternalID string           `json:"agentExternalID"`
	Items           []chatdInboxItem `json:"items"`
	HasMoreBefore   bool             `json:"hasMoreBefore"`
}

type messageInboxItem struct {
	Reason           string                   `json:"reason"`
	IsUnread         bool                     `json:"isUnread"`
	ConversationID   string                   `json:"conversationID"`
	ConversationName string                   `json:"conversationName"`
	MessageID        string                   `json:"messageID"`
	RootMessageID    string                   `json:"rootMessageID,omitempty"`
	Author           messengerPersonShown     `json:"author"`
	Text             string                   `json:"text"`
	CreatedAt        int64                    `json:"createdAt"`
	Attachments      []messageAttachmentShown `json:"attachments,omitempty"`
}

type messageInboxResult struct {
	Items      []messageInboxItem `json:"items"`
	NextCursor string             `json:"nextCursor,omitempty"`
}

func (service Service) invokeMessageInboxListTool(ctx context.Context, request capabilities.ToolInvokeRequest) (capabilities.ToolInvokeResponse, error) {
	if response, isDenied := service.authorizePlatformMessageTool(ctx, request); isDenied {
		return response, nil
	}
	if !isOrderedByTheRequesterDirectly(request.Context) {
		return platformToolErrorResponse(request.ToolName, platformToolStaticFailure("requester_only", "authorization",
			"the inbox holds conversations the agent is not in, so it is answered only to the requester's own call; use conversation_list and message_search instead")), nil
	}
	input, after, errorValue := decodeMessageInboxInput(request.Input)
	if errorValue != nil {
		return platformToolErrorResponse(request.ToolName, platformToolStaticFailure("invalid_input", "input_decode", errorValue.Error())), nil
	}
	requesterPubkeyHex, response, isRefused := service.requesterMessengerKey(ctx, request)
	if isRefused {
		return response, nil
	}
	directory := service.directoryAsked(ctx)
	conversations := make(chan requesterConversationsAnswer, 1)
	go func() {
		answered, errorValue := service.requesterConversations(ctx, requesterPubkeyHex)
		conversations <- requesterConversationsAnswer{conversations: answered.Conversations, errorValue: errorValue}
	}()
	inbox, inboxError := service.inboxOfTheRequester(ctx, requesterPubkeyHex, input, after)
	named := <-conversations
	if errorValue := errors.Join(inboxError, named.errorValue); errorValue != nil {
		return platformToolErrorResponse(request.ToolName, platformToolFailureForError("message_inbox", "platform_unavailable", errorValue)), nil
	}
	page, nextCursor := pageOfInbox(inbox, after, input.Limit)
	names := service.namesOnceAnswered(directory, inbox.AgentExternalID, request)
	return platformToolSuccessResponse(request.ToolName, "ok", messageInboxResult{
		Items:      inboxItemsShown(page, names, conversationNames(named.conversations, requesterPubkeyHex, names)),
		NextCursor: nextCursor,
	})
}

type requesterConversationsAnswer struct {
	conversations []requesterConversation
	errorValue    error
}

func (service Service) inboxOfTheRequester(ctx context.Context, requesterPubkeyHex string, input messageInboxInput, after messageInboxPosition) (chatdInbox, error) {
	fields := map[string]any{}
	if input.UnreadOnly {
		fields["unreadOnly"] = true
	}
	if len(input.ExcludeConversationIDs) > 0 {
		fields["excludeConversationIDs"] = input.ExcludeConversationIDs
	}
	if after.Until != "" {
		fields["until"] = after.Until
	}
	var inbox chatdInbox
	errorValue := service.askChatdAsTheRequester(ctx, "requester.inbox.list", requesterPubkeyHex, fields, &inbox)
	return inbox, errorValue
}

func conversationNames(conversations []requesterConversation, requesterPubkeyHex string, names messengerNames) map[string]string {
	nameByID := make(map[string]string, len(conversations))
	for _, conversation := range conversations {
		nameByID[conversation.ID] = conversationName(conversation, requesterPubkeyHex, names)
	}
	return nameByID
}

func conversationName(conversation requesterConversation, requesterPubkeyHex string, names messengerNames) string {
	if conversation.Kind != "dm" {
		return conversation.Name
	}
	counterparts := []string{}
	for _, person := range names.shownAll(counterpartsOf(conversation.ParticipantExternalIDs, requesterPubkeyHex)) {
		counterparts = append(counterparts, person.Name)
	}
	return firstNonEmpty(strings.Join(counterparts, ", "), conversation.Name)
}

func pageOfInbox(inbox chatdInbox, after messageInboxPosition, limit int) ([]chatdInboxItem, string) {
	fresh := slices.DeleteFunc(slices.Clone(inbox.Items), func(item chatdInboxItem) bool {
		return slices.Contains(after.SeenMessageIDs, item.Message.ID)
	})
	page := fresh[:min(len(fresh), limit)]
	if len(page) == len(fresh) && !inbox.HasMoreBefore {
		return page, ""
	}
	return page, encodeMessageInboxCursor(positionAfter(page, after))
}

func positionAfter(page []chatdInboxItem, after messageInboxPosition) messageInboxPosition {
	if len(page) == 0 {
		return oneSecondBefore(after)
	}
	position := messageInboxPosition{Until: page[len(page)-1].Message.PostedAt}
	if position.Until == after.Until {
		position.SeenMessageIDs = slices.Clone(after.SeenMessageIDs)
	}
	for _, item := range page {
		if item.Message.PostedAt == position.Until {
			position.SeenMessageIDs = append(position.SeenMessageIDs, item.Message.ID)
		}
	}
	return position
}

func oneSecondBefore(position messageInboxPosition) messageInboxPosition {
	until, errorValue := time.Parse(time.RFC3339Nano, position.Until)
	if errorValue != nil {
		return messageInboxPosition{}
	}
	return messageInboxPosition{Until: until.Add(-time.Second).UTC().Format(time.RFC3339Nano)}
}

func inboxItemsShown(items []chatdInboxItem, names messengerNames, nameOfConversation map[string]string) []messageInboxItem {
	shown := make([]messageInboxItem, 0, len(items))
	for _, item := range items {
		shown = append(shown, messageInboxItem{
			Reason:           item.Reason,
			IsUnread:         item.IsUnread,
			ConversationID:   item.Message.ConversationID,
			ConversationName: nameOfConversation[item.Message.ConversationID],
			MessageID:        item.Message.ID,
			RootMessageID:    item.Message.ParentID,
			Author:           authorShown(names, item.Message.AuthorExternalID, item.Message.Webhook),
			Text:             item.Message.Body,
			CreatedAt:        millisecondsOf(item.Message.PostedAt),
			Attachments:      attachmentsShown(item.Message.Attachments),
		})
	}
	return shown
}

func encodeMessageInboxCursor(position messageInboxPosition) string {
	if position.Until == "" {
		return ""
	}
	document, _ := json.Marshal(position)
	return base64.RawURLEncoding.EncodeToString(document)
}

func decodeMessageInboxCursor(cursor string) (messageInboxPosition, error) {
	malformed := errors.New("cursor is not one a message_inbox_list result gave; omit it to start from the newest message")
	document, errorValue := base64.RawURLEncoding.DecodeString(cursor)
	if errorValue != nil {
		return messageInboxPosition{}, malformed
	}
	var position messageInboxPosition
	if json.Unmarshal(document, &position) != nil {
		return messageInboxPosition{}, malformed
	}
	if _, errorValue := time.Parse(time.RFC3339Nano, position.Until); errorValue != nil {
		return messageInboxPosition{}, malformed
	}
	return position, nil
}

func decodeMessageInboxInput(document json.RawMessage) (messageInboxInput, messageInboxPosition, error) {
	input := messageInboxInput{}
	if len(bytes.TrimSpace(document)) > 0 {
		if errorValue := json.Unmarshal(document, &input); errorValue != nil {
			return messageInboxInput{}, messageInboxPosition{}, errorValue
		}
	}
	if input.Limit < 0 || input.Limit > messageInboxMaximumLimit {
		return messageInboxInput{}, messageInboxPosition{}, errors.New("limit must be between 1 and 50")
	}
	if input.Limit == 0 {
		input.Limit = messageInboxDefaultLimit
	}
	input.Cursor = strings.TrimSpace(input.Cursor)
	if input.Cursor == "" {
		return input, messageInboxPosition{}, nil
	}
	after, errorValue := decodeMessageInboxCursor(input.Cursor)
	return input, after, errorValue
}
