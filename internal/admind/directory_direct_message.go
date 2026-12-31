package admind

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
)

var (
	errDirectoryUnavailable = errors.New("this host has no company directory configured")
	errNoActiveMember       = errors.New("no active member has this address, so nothing can be sent as them")
	errThreadElsewhere      = errors.New("the message to reply to is not in the direct conversation between these two people")
)

type directoryDirectMessageRequest struct {
	SenderEmail    string              `json:"senderEmail"`
	RecipientEmail string              `json:"recipientEmail"`
	Message        string              `json:"message"`
	Attachments    []json.RawMessage   `json:"attachments"`
	Thread         directMessageThread `json:"thread"`
	SendID         string              `json:"sendID"`
}

func (payload directoryDirectMessageRequest) isMoreThanText() bool {
	return len(payload.Attachments) > 0 || payload.Thread.RootMessageID != "" || payload.SendID != ""
}

type directMessageThread struct {
	ChannelID     string `json:"channelID"`
	RootMessageID string `json:"rootMessageID"`
}

type directoryDirectMessageResponse struct {
	ChannelID string `json:"channelID"`
	MessageID string `json:"messageID"`
}

// handleDirectoryDirectMessage carries a message somebody asked the agent to
// pass on, and sends it under their own name rather than the agent's. The
// recipient sees a colleague writing to them, which is what happened.
//
// The sender's secret is derived here and handed only to chatd, because the
// seed lives with this process: the capability layer names two members and
// never holds a key. A sender the company cannot key is refused rather than
// quietly rewritten to the agent, so nobody's words go out under a name they
// did not choose.
func (service *Service) handleDirectoryDirectMessage(responseWriter http.ResponseWriter, request *http.Request) {
	var payload directoryDirectMessageRequest
	if errorValue := json.NewDecoder(request.Body).Decode(&payload); errorValue != nil {
		http.Error(responseWriter, "invalid request", http.StatusBadRequest)
		return
	}
	senderEmail := strings.ToLower(strings.TrimSpace(payload.SenderEmail))
	recipientEmail := strings.ToLower(strings.TrimSpace(payload.RecipientEmail))
	message := strings.TrimSpace(payload.Message)
	if senderEmail == "" || (message == "" && len(payload.Attachments) == 0) {
		http.Error(responseWriter, "senderEmail and a message or attachments are required", http.StatusBadRequest)
		return
	}

	senderSecretHex, errorValue := service.memberBuzzSecret(request.Context(), senderEmail)
	if errorValue != nil {
		http.Error(responseWriter, errorValue.Error(), http.StatusConflict)
		return
	}
	recipientPubkeyHex := ""
	if recipientEmail != "" {
		pubkeyHex, status, errorValue := service.memberBuzzPublicKey(request.Context(), recipientEmail)
		if errorValue != nil {
			http.Error(responseWriter, errorValue.Error(), status)
			return
		}
		recipientPubkeyHex = pubkeyHex
	}
	if service.directMessageIsBlocked(request.Context(), senderEmail, recipientEmail) {
		writeBlockedDirectMessageRefusal(responseWriter)
		return
	}

	var sent directoryDirectMessageResponse
	if payload.isMoreThanText() {
		sent, errorValue = service.sendIntoDirectConversation(request.Context(), senderSecretHex, recipientPubkeyHex, payload)
	} else {
		errorValue = service.sendDirectMessageText(request.Context(), senderSecretHex, recipientPubkeyHex, message, &sent)
	}
	if errors.Is(errorValue, errThreadElsewhere) {
		http.Error(responseWriter, errorValue.Error(), http.StatusConflict)
		return
	}
	if errorValue != nil {
		http.Error(responseWriter, errorValue.Error(), http.StatusBadGateway)
		return
	}
	responseWriter.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(responseWriter).Encode(sent)
}

func (service *Service) sendDirectMessageText(ctx context.Context, senderSecretHex string, recipientPubkeyHex string, message string, sent *directoryDirectMessageResponse) error {
	sendRequest := map[string]any{"userSecretHex": senderSecretHex, "message": message}
	if recipientPubkeyHex != "" {
		sendRequest["counterpartPubkeyHex"] = recipientPubkeyHex
	}
	return service.chatdPlatformRequest(ctx, "dm.send", sendRequest, sent)
}

func (service *Service) memberBuzzPublicKey(ctx context.Context, email string) (string, int, error) {
	secretHex, errorValue := service.memberBuzzSecret(ctx, email)
	if errorValue != nil {
		return "", http.StatusNotFound, errorValue
	}
	pubkeyHex, errorValue := buzzPublicKey(secretHex)
	if errorValue != nil {
		return "", http.StatusBadGateway, errorValue
	}
	return pubkeyHex, http.StatusOK, nil
}

// memberBuzzSecret answers the key of somebody who works here. Being in the
// directory is what makes an identity derivable, so a stranger's address never
// mints one.
func (service *Service) memberBuzzSecret(ctx context.Context, email string) (string, error) {
	client := service.centralPlane()
	if client == nil {
		return "", errDirectoryUnavailable
	}
	member, isKnown, errorValue := client.MemberByEmail(ctx, email)
	if errorValue != nil {
		return "", errorValue
	}
	if !isKnown || !member.IsWorking {
		return "", errNoActiveMember
	}
	return service.personBuzzSecret(ctx, email)
}
