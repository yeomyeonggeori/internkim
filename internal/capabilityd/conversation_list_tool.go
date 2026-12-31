package capabilityd

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"slices"
	"sort"
	"strings"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/agentname"
	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

const conversationListToolName = "conversation_list"

const (
	conversationListDefaultLimit = 30
	conversationListMaximumLimit = 100
)

const (
	listedConversationAgent   = "agent"
	listedConversationPerson  = "person"
	listedConversationChannel = "channel"
)

type conversationListInput struct {
	Limit         int    `json:"limit"`
	Cursor        string `json:"cursor"`
	IncludeHidden bool   `json:"includeHidden"`
}

type listedConversation struct {
	ConversationID string `json:"conversationID"`
	Kind           string `json:"kind"`
	Name           string `json:"name"`
	PersonID       string `json:"personID,omitempty"`
	Visibility     string `json:"visibility,omitempty"`
	Description    string `json:"description,omitempty"`
	UnreadCount    *int   `json:"unreadCount,omitempty"`
	IsHidden       bool   `json:"isHidden,omitempty"`
	LastMessageAt  string `json:"lastMessageAt,omitempty"`

	lastMessageTime time.Time
}

type conversationListResult struct {
	Conversations []listedConversation `json:"conversations"`
	TotalCount    int                  `json:"totalCount"`
	NextCursor    string               `json:"nextCursor,omitempty"`
}

type directoryAnswer struct {
	people     []directoryPerson
	errorValue error
}

func (service Service) invokeConversationListTool(ctx context.Context, request capabilities.ToolInvokeRequest) (capabilities.ToolInvokeResponse, error) {
	if response, isDenied := service.authorizePlatformMessageTool(ctx, request); isDenied {
		return response, nil
	}
	input, after, errorValue := decodeConversationListInput(request.Input)
	if errorValue != nil {
		return platformToolErrorResponse(request.ToolName, platformToolStaticFailure("invalid_input", "input_decode", errorValue.Error())), nil
	}
	requesterPubkeyHex, response, isRefused := service.requesterMessengerKey(ctx, request)
	if isRefused {
		return response, nil
	}
	directory := service.directoryAsked(ctx)
	answered, conversationsError := service.requesterConversations(ctx, requesterPubkeyHex)
	people := <-directory
	if conversationsError != nil {
		return platformToolErrorResponse(request.ToolName, platformToolFailureForError("conversation_list", "platform_unavailable", conversationsError)), nil
	}
	if people.errorValue != nil {
		return platformToolErrorResponse(request.ToolName, platformToolFailureForError("conversation_list", "directory_unavailable", people.errorValue)), nil
	}
	conversations := listedConversations(answered.Conversations, requesterPubkeyHex, people.people, service.companyMessenger())
	if !input.IncludeHidden {
		conversations = slices.DeleteFunc(conversations, listedConversation.isOutOfReach)
	}
	return platformToolSuccessResponse(request.ToolName, "ok", pageOfConversations(conversations, after, input.Limit))
}

func (conversation listedConversation) isOutOfReach() bool {
	return conversation.IsHidden || conversation.isWithSomebodyWhoLeft()
}

func (conversation listedConversation) isWithSomebodyWhoLeft() bool {
	return conversation.Kind == listedConversationPerson && conversation.PersonID == ""
}

func listedConversations(conversations []requesterConversation, requesterPubkeyHex string, people []directoryPerson, messenger string) []listedConversation {
	listed := []listedConversation{}
	for _, conversation := range conversations {
		entry, isListed := listedConversationOf(conversation, requesterPubkeyHex, people, messenger)
		if !isListed {
			continue
		}
		entry.IsHidden = conversation.IsHidden
		if conversation.Unread != nil {
			entry.UnreadCount = &conversation.Unread.Value
		}
		listed = append(listed, withLastMessageTime(entry, conversation.LastMessageAt))
	}
	sort.SliceStable(listed, func(left, right int) bool {
		return listed[left].isBefore(listed[right])
	})
	return listed
}

func listedConversationOf(conversation requesterConversation, requesterPubkeyHex string, people []directoryPerson, messenger string) (listedConversation, bool) {
	entry := listedConversation{ConversationID: conversation.ID, Name: conversation.Name}
	if conversation.Kind != "dm" {
		entry.Kind = listedConversationChannel
		entry.Visibility = visibilityOf(conversation.IsPrivate)
		entry.Description = conversation.Description
		return entry, true
	}
	counterparts := counterpartsOf(conversation.ParticipantExternalIDs, requesterPubkeyHex)
	if len(counterparts) != 1 {
		return listedConversation{}, false
	}
	if conversation.IsWithTheAgent {
		entry.Kind = listedConversationAgent
		entry.Name = agentname.Primary
		return entry, true
	}
	entry.Kind = listedConversationPerson
	person, isKnown := personWithMessengerAccount(people, messenger, counterparts[0])
	if !isKnown {
		return entry, true
	}
	entry.PersonID = person.MemberID
	if name := strings.TrimSpace(person.Name); name != "" {
		entry.Name = name
	}
	return entry, true
}

func counterpartsOf(participants []string, requesterPubkeyHex string) []string {
	counterparts := []string{}
	for _, participant := range participants {
		if !strings.EqualFold(strings.TrimSpace(participant), strings.TrimSpace(requesterPubkeyHex)) {
			counterparts = append(counterparts, participant)
		}
	}
	return counterparts
}

func personWithMessengerAccount(people []directoryPerson, messenger string, pubkeyHex string) (directoryPerson, bool) {
	for _, person := range people {
		account := strings.TrimSpace(person.Messenger[messenger])
		if account != "" && strings.EqualFold(account, strings.TrimSpace(pubkeyHex)) {
			return person, true
		}
	}
	return directoryPerson{}, false
}

func withLastMessageTime(entry listedConversation, lastMessageAt string) listedConversation {
	arrivedAt, errorValue := time.Parse(time.RFC3339Nano, strings.TrimSpace(lastMessageAt))
	if errorValue != nil {
		return entry
	}
	entry.lastMessageTime = arrivedAt
	entry.LastMessageAt = arrivedAt.UTC().Format(time.RFC3339Nano)
	return entry
}

func (conversation listedConversation) isBefore(other listedConversation) bool {
	if !conversation.lastMessageTime.Equal(other.lastMessageTime) {
		if conversation.lastMessageTime.IsZero() || other.lastMessageTime.IsZero() {
			return other.lastMessageTime.IsZero()
		}
		return conversation.lastMessageTime.After(other.lastMessageTime)
	}
	if conversation.Name != other.Name {
		return conversation.Name < other.Name
	}
	return conversation.ConversationID < other.ConversationID
}

func decodeConversationListInput(document json.RawMessage) (conversationListInput, *conversationListPosition, error) {
	input := conversationListInput{}
	if len(bytes.TrimSpace(document)) > 0 {
		if errorValue := json.Unmarshal(document, &input); errorValue != nil {
			return conversationListInput{}, nil, errorValue
		}
	}
	if input.Limit < 0 || input.Limit > conversationListMaximumLimit {
		return conversationListInput{}, nil, errors.New("limit must be between 1 and 100")
	}
	if input.Limit == 0 {
		input.Limit = conversationListDefaultLimit
	}
	input.Cursor = strings.TrimSpace(input.Cursor)
	if input.Cursor == "" {
		return input, nil, nil
	}
	after, errorValue := decodeConversationListCursor(input.Cursor)
	return input, after, errorValue
}
