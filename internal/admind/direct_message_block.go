package admind

import (
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/centralplane"
	blueclawruntime "github.com/yeomyeonggeori/internkim/internal/runtime/blueclaw"
)

// BlockedDirectMessageReason is the reason a refused direct message carries
// when the two people stand in a block.
const BlockedDirectMessageReason = "blocked"

const (
	memberBlockLookupTimeout    = 5 * time.Second
	peopleInADirectConversation = 2
)

type directMessageRefusal struct {
	Error  string `json:"error"`
	Reason string `json:"reason"`
}

// directMessageIsBlocked answers whether either member blocked the other, in
// which case neither writes to the other. A record that cannot say is not a
// block: the message goes, and the warning says it went unchecked, which is
// what the relay does for the same question.
func (service *Service) directMessageIsBlocked(ctx context.Context, senderEmail string, recipientEmail string) bool {
	if recipientEmail == "" || recipientEmail == senderEmail {
		return false
	}
	isBlocked, errorValue := service.membersStandInABlock(ctx, senderEmail, recipientEmail)
	if errorValue != nil {
		slog.WarnContext(ctx, "a direct message went through without a block check",
			"senderEmail", senderEmail, "recipientEmail", recipientEmail, "error", errorValue)
		return false
	}
	return isBlocked
}

func (service *Service) membersStandInABlock(ctx context.Context, senderEmail string, recipientEmail string) (bool, error) {
	client := service.centralPlane()
	if client == nil {
		return false, errDirectoryUnavailable
	}
	lookupContext, cancel := context.WithTimeout(ctx, memberBlockLookupTimeout)
	defer cancel()
	sender, isSenderKnown, errorValue := client.MemberByEmail(lookupContext, senderEmail)
	if errorValue != nil {
		return false, errorValue
	}
	recipient, isRecipientKnown, errorValue := client.MemberByEmail(lookupContext, recipientEmail)
	if errorValue != nil {
		return false, errorValue
	}
	if !isSenderKnown || !isRecipientKnown {
		return false, nil
	}
	counterparts, errorValue := client.MemberBlockCounterparts(lookupContext, sender.MemberID)
	if errorValue != nil {
		return false, errorValue
	}
	return slices.Contains(counterparts, recipient.MemberID), nil
}

type listedConversation struct {
	ID                     string   `json:"id"`
	Kind                   string   `json:"kind"`
	ParticipantExternalIDs []string `json:"participantExternalIDs"`
}

type listedConversations struct {
	Conversations []listedConversation `json:"conversations"`
}

// channelMessageIsBlocked answers whether a member writing into a channel by
// its identifier would reach somebody they stand in a block with. Only a
// direct conversation of exactly two people carries a block; a group channel and
// the member's conversation with the agent take the message. As with a message
// addressed by name, a record or messenger that cannot say lets it through
// with a warning.
func (service *Service) channelMessageIsBlocked(ctx context.Context, senderEmail string, userSecretHex string, channelID string) bool {
	isBlocked, errorValue := service.channelHoldsABlockedCounterpart(ctx, senderEmail, userSecretHex, channelID)
	if errorValue != nil {
		slog.WarnContext(ctx, "a direct message went through without a block check",
			"senderEmail", senderEmail, "channelID", channelID, "error", errorValue)
		return false
	}
	return isBlocked
}

func (service *Service) channelHoldsABlockedCounterpart(ctx context.Context, senderEmail string, userSecretHex string, channelID string) (bool, error) {
	client := service.centralPlane()
	if client == nil {
		return false, errDirectoryUnavailable
	}
	lookupContext, cancel := context.WithTimeout(ctx, memberBlockLookupTimeout)
	defer cancel()
	sender, isSenderKnown, errorValue := client.MemberByEmail(lookupContext, senderEmail)
	if errorValue != nil || !isSenderKnown {
		return false, errorValue
	}
	counterparts, errorValue := client.MemberBlockCounterparts(lookupContext, sender.MemberID)
	if errorValue != nil || len(counterparts) == 0 {
		return false, errorValue
	}
	participants, errorValue := service.directConversationParticipants(lookupContext, userSecretHex, channelID)
	if errorValue != nil || len(participants) == 0 {
		return false, errorValue
	}
	members, errorValue := client.Members(lookupContext)
	if errorValue != nil {
		return false, errorValue
	}
	return slices.ContainsFunc(members, func(member centralplane.Member) bool {
		return member.MemberID != sender.MemberID &&
			slices.Contains(counterparts, member.MemberID) &&
			isParticipant(member, participants)
	}), nil
}

func isParticipant(member centralplane.Member, participantKeys []string) bool {
	messengerKey := strings.ToLower(strings.TrimSpace(member.Messenger[blueclawruntime.BlueclawMessengerPlatform]))
	return messengerKey != "" && slices.Contains(participantKeys, messengerKey)
}

func (service *Service) directConversationParticipants(ctx context.Context, userSecretHex string, channelID string) ([]string, error) {
	var listed listedConversations
	if errorValue := service.chatdPlatformRequest(ctx, "conversations.list", map[string]any{"userSecretHex": userSecretHex}, &listed); errorValue != nil {
		return nil, errorValue
	}
	for _, conversation := range listed.Conversations {
		if conversation.ID != channelID || conversation.Kind != "dm" || len(conversation.ParticipantExternalIDs) != peopleInADirectConversation {
			continue
		}
		participants := make([]string, 0, len(conversation.ParticipantExternalIDs))
		for _, externalID := range conversation.ParticipantExternalIDs {
			participants = append(participants, strings.ToLower(strings.TrimSpace(externalID)))
		}
		return participants, nil
	}
	return nil, nil
}

func writeBlockedDirectMessageRefusal(responseWriter http.ResponseWriter) {
	responseWriter.Header().Set("Content-Type", "application/json")
	responseWriter.WriteHeader(http.StatusForbidden)
	_ = json.NewEncoder(responseWriter).Encode(directMessageRefusal{
		Error:  "this conversation does not take messages",
		Reason: BlockedDirectMessageReason,
	})
}
