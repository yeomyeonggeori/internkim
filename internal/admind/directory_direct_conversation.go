package admind

import (
	"context"
	"errors"
	"strings"
)

const messengerSecretCredentialKind = "buzz-secret"

func (service *Service) sendIntoDirectConversation(ctx context.Context, senderSecretHex string, recipientPubkeyHex string, payload directoryDirectMessageRequest) (directoryDirectMessageResponse, error) {
	ensureRequest := map[string]any{"userSecretHex": senderSecretHex}
	if recipientPubkeyHex != "" {
		ensureRequest["counterpartPubkeyHex"] = recipientPubkeyHex
	}
	var conversation chatdDirectMessageChannel
	if errorValue := service.chatdPlatformRequest(ctx, "dm.ensure", ensureRequest, &conversation); errorValue != nil {
		return directoryDirectMessageResponse{}, errorValue
	}
	if strings.TrimSpace(conversation.ChannelID) == "" {
		return directoryDirectMessageResponse{}, errors.New("chatd dm.ensure named no conversation to send the message into")
	}
	if payload.Thread.RootMessageID != "" && payload.Thread.ChannelID != conversation.ChannelID {
		return directoryDirectMessageResponse{}, errThreadElsewhere
	}
	sendRequest := map[string]any{
		"actor":          map[string]string{"kind": messengerSecretCredentialKind, "secret": senderSecretHex},
		"conversationID": conversation.ChannelID,
		"body":           strings.TrimSpace(payload.Message),
	}
	if len(payload.Attachments) > 0 {
		sendRequest["attachments"] = payload.Attachments
	}
	if payload.Thread.RootMessageID != "" {
		sendRequest["parentID"] = payload.Thread.RootMessageID
	}
	if payload.SendID != "" {
		sendRequest["sendID"] = payload.SendID
	}
	var sent struct {
		ID string `json:"id"`
	}
	if errorValue := service.chatdPlatformRequest(ctx, "person.message.send", sendRequest, &sent); errorValue != nil {
		return directoryDirectMessageResponse{}, errorValue
	}
	if strings.TrimSpace(sent.ID) == "" {
		return directoryDirectMessageResponse{}, errors.New("chatd person.message.send returned no message ID")
	}
	return directoryDirectMessageResponse{ChannelID: conversation.ChannelID, MessageID: sent.ID}, nil
}
