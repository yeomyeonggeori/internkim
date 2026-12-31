package capabilityd

import "context"

type requesterConversation struct {
	ID                     string                   `json:"id"`
	Name                   string                   `json:"name"`
	Description            string                   `json:"description,omitempty"`
	Kind                   string                   `json:"kind"`
	IsHidden               bool                     `json:"isHidden"`
	IsPrivate              bool                     `json:"isPrivate"`
	ParticipantExternalIDs []string                 `json:"participantExternalIDs"`
	RoleOfExternalID       map[string]string        `json:"roleOfExternalID,omitempty"`
	Unread                 *requesterUnreadMessages `json:"unread,omitempty"`
	LastMessageAt          string                   `json:"lastMessageAt"`
	IsWithTheAgent         bool                     `json:"isWithTheAgent"`
}

type requesterUnreadMessages struct {
	Value int `json:"value"`
}

type requesterConversationList struct {
	AgentExternalID string                  `json:"agentExternalID"`
	Conversations   []requesterConversation `json:"conversations"`
}

func (service Service) requesterConversations(ctx context.Context, requesterPubkeyHex string) (requesterConversationList, error) {
	var answered requesterConversationList
	errorValue := service.askChatdAsTheRequester(ctx, "requester.conversations.list", requesterPubkeyHex, map[string]any{}, &answered)
	return answered, errorValue
}

func (list requesterConversationList) withID(conversationID string) (requesterConversation, bool) {
	for _, conversation := range list.Conversations {
		if conversation.ID == conversationID {
			return conversation, true
		}
	}
	return requesterConversation{}, false
}
