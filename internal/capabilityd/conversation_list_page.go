package capabilityd

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"sort"
	"time"
)

type conversationListPosition struct {
	LastMessageAt  string `json:"lastMessageAt"`
	Name           string `json:"name"`
	ConversationID string `json:"conversationID"`
}

func pageOfConversations(conversations []listedConversation, after *conversationListPosition, limit int) conversationListResult {
	remaining := conversations
	if after != nil {
		afterEntry := after.asListedConversation()
		start := sort.Search(len(conversations), func(index int) bool {
			return afterEntry.isBefore(conversations[index])
		})
		remaining = conversations[start:]
	}
	result := conversationListResult{Conversations: remaining, TotalCount: len(conversations)}
	if len(remaining) > limit {
		result.Conversations = remaining[:limit]
		result.NextCursor = encodeConversationListCursor(remaining[limit-1])
	}
	return result
}

func (position conversationListPosition) asListedConversation() listedConversation {
	entry := listedConversation{ConversationID: position.ConversationID, Name: position.Name}
	if position.LastMessageAt == "" {
		return entry
	}
	return withLastMessageTime(entry, position.LastMessageAt)
}

func encodeConversationListCursor(conversation listedConversation) string {
	document, _ := json.Marshal(conversationListPosition{
		LastMessageAt:  conversation.LastMessageAt,
		Name:           conversation.Name,
		ConversationID: conversation.ConversationID,
	})
	return base64.RawURLEncoding.EncodeToString(document)
}

func decodeConversationListCursor(cursor string) (*conversationListPosition, error) {
	malformed := errors.New("cursor is not one a conversation_list result gave; omit it to start from the newest conversation")
	document, errorValue := base64.RawURLEncoding.DecodeString(cursor)
	if errorValue != nil {
		return nil, malformed
	}
	var position conversationListPosition
	if json.Unmarshal(document, &position) != nil || position.ConversationID == "" {
		return nil, malformed
	}
	if position.LastMessageAt != "" {
		if _, errorValue := time.Parse(time.RFC3339Nano, position.LastMessageAt); errorValue != nil {
			return nil, malformed
		}
	}
	return &position, nil
}
