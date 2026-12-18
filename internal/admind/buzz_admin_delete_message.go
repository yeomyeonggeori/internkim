package admind

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"slices"
	"strings"

	nostr "github.com/nbd-wtf/go-nostr"

	"github.com/yeomyeonggeori/internkim/internal/buzzidentity"
)

type buzzAdminDeleteMessageRequest struct {
	Email     string `json:"email"`
	AuthorKey string `json:"authorKey"`
	ChannelID string `json:"channelID"`
	EventID   string `json:"eventID"`
}

// messageDeleteSigner is the key a delete is signed with and the key the
// message has to have been written by. The two are one key when the author
// deletes their own message, and differ when somebody who administers the
// conversation removes it.
type messageDeleteSigner struct {
	secretHex string
	authorKey string
}

// MessageCannotBeRemovedCode marks a reported message no key this company
// holds may ever delete, so asking again changes nothing. The web reads the
// same code, and a conformance test holds the two together.
const MessageCannotBeRemovedCode = "message_cannot_be_removed"

type messageDeleteRefusal struct {
	status    int
	message   string
	errorCode string
}

type buzzAdminDeletedMessage struct {
	ChannelID   string `json:"channelID"`
	EventID     string `json:"eventID"`
	AlreadyGone bool   `json:"alreadyGone"`
}

// handleBuzzAdminDeleteMessage deletes one message a company administrator
// decided to remove after it was reported. The relay takes a delete from the
// message's author or from an owner or administrator of its channel, and an
// administrator holds no seat in a direct conversation between two others.
// Given the author's key, the delete is signed by the author when this host
// derives that key, otherwise by the deciding administrator or the agent when
// the relay lists either as an owner or administrator of the conversation, and
// is refused when neither holds. Without one, it is signed with the named
// person's key, or the agent's when no email is given. It is published only
// once the relay shows the message sits in the named conversation and was
// written by the author.
func (service *Service) handleBuzzAdminDeleteMessage(responseWriter http.ResponseWriter, request *http.Request) {
	if request.Method != http.MethodPost {
		http.NotFound(responseWriter, request)
		return
	}
	if !arrivedOnRequesterSocket(request) && !service.authorizeInternalOrWebMemberRequest(request) {
		http.Error(responseWriter, "member access required", http.StatusForbidden)
		return
	}
	callerEmail := service.actorEmailAllowingAssertedRequester(request)
	if !service.isCurrentAdminEmail(request.Context(), callerEmail) && !service.isClaimedAdminEmail(callerEmail) {
		http.Error(responseWriter, "admin access required", http.StatusForbidden)
		return
	}
	var payload buzzAdminDeleteMessageRequest
	if errorValue := json.NewDecoder(request.Body).Decode(&payload); errorValue != nil {
		http.Error(responseWriter, "invalid request", http.StatusBadRequest)
		return
	}
	channelID := strings.TrimSpace(payload.ChannelID)
	eventID := strings.TrimSpace(payload.EventID)
	if channelID == "" || eventID == "" {
		http.Error(responseWriter, "channelID and eventID are required", http.StatusBadRequest)
		return
	}
	authorKey := strings.ToLower(strings.TrimSpace(payload.AuthorKey))
	if authorKey != "" && !isBuzzPubkeyHex(authorKey) {
		writeMessageDeleteRefusal(responseWriter, permanentDeleteRefusal(http.StatusBadRequest, "authorKey must be 64 hexadecimal characters"))
		return
	}
	authorEmail := strings.ToLower(strings.TrimSpace(payload.Email))
	signer, signerRefusal := service.messageDeleteSignerFor(request.Context(), callerEmail, authorEmail, authorKey, channelID)
	if signerRefusal.message != "" {
		writeMessageDeleteRefusal(responseWriter, signerRefusal)
		return
	}
	deleted, deleteRefusal := service.deleteOneBuzzMessage(request.Context(), signer, channelID, eventID)
	if deleteRefusal.message != "" {
		writeMessageDeleteRefusal(responseWriter, deleteRefusal)
		return
	}
	service.writeJSON(responseWriter, deleted)
}

func (service *Service) messageDeleteSignerFor(ctx context.Context, deciderEmail string, authorEmail string, authorKey string, channelID string) (messageDeleteSigner, messageDeleteRefusal) {
	if authorKey != "" {
		return service.signerForTheAuthorKey(ctx, deciderEmail, authorEmail, authorKey, channelID)
	}
	secretHex, status, refusal := service.authorSecret(ctx, authorEmail)
	if refusal != "" {
		return messageDeleteSigner{}, transientDeleteRefusal(status, refusal)
	}
	signerKey, errorValue := nostr.GetPublicKey(secretHex)
	if errorValue != nil {
		return messageDeleteSigner{}, transientDeleteRefusal(http.StatusInternalServerError, "the author's messenger key has no public half: "+errorValue.Error())
	}
	return messageDeleteSigner{secretHex: secretHex, authorKey: signerKey}, messageDeleteRefusal{}
}

func (service *Service) signerForTheAuthorKey(ctx context.Context, deciderEmail string, authorEmail string, authorKey string, channelID string) (messageDeleteSigner, messageDeleteRefusal) {
	seed := service.buzzKeySeed()
	if seed == "" {
		return messageDeleteSigner{}, transientDeleteRefusal(http.StatusNotImplemented, "buzz key seed is not configured")
	}
	if secretHex := service.heldSecretOfTheAuthor(ctx, seed, authorEmail, authorKey); secretHex != "" {
		return messageDeleteSigner{secretHex: secretHex, authorKey: authorKey}, messageDeleteRefusal{}
	}
	secretHex, errorValue := service.conversationAdministratorSecret(ctx, seed, deciderEmail, channelID)
	if errorValue != nil {
		return messageDeleteSigner{}, transientDeleteRefusal(http.StatusBadGateway,
			"the relay did not answer who administers conversation "+channelID+": "+errorValue.Error())
	}
	if secretHex == "" {
		return messageDeleteSigner{}, permanentDeleteRefusal(http.StatusConflict,
			"nobody the company holds a key for may delete this message: its author's key "+authorKey+
				" is not one this host derives, and neither the deciding administrator nor the agent owns or administers conversation "+channelID)
	}
	return messageDeleteSigner{secretHex: secretHex, authorKey: authorKey}, messageDeleteRefusal{}
}

// permanentDeleteRefusal is a refusal no retry can get past, marked with the
// code the web reads to say so.
func permanentDeleteRefusal(status int, message string) messageDeleteRefusal {
	return messageDeleteRefusal{status: status, message: message, errorCode: MessageCannotBeRemovedCode}
}

func transientDeleteRefusal(status int, message string) messageDeleteRefusal {
	return messageDeleteRefusal{status: status, message: message}
}

func writeMessageDeleteRefusal(responseWriter http.ResponseWriter, refusal messageDeleteRefusal) {
	if refusal.errorCode == "" {
		http.Error(responseWriter, refusal.message, refusal.status)
		return
	}
	responseWriter.Header().Set("Content-Type", "application/json")
	responseWriter.WriteHeader(refusal.status)
	_ = json.NewEncoder(responseWriter).Encode(map[string]string{"error": refusal.message, "errorCode": refusal.errorCode})
}

// heldSecretOfTheAuthor answers the secret of the key that wrote the message
// when this host derives it: the named person's, the agent's, or that of any
// address the host knows. An empty answer means the author's key is not held.
func (service *Service) heldSecretOfTheAuthor(ctx context.Context, seed string, authorEmail string, authorKey string) string {
	candidates := []string{buzzidentity.Secret(seed, buzzidentity.AgentSubject)}
	if authorEmail != "" {
		if secretHex, errorValue := service.personBuzzSecret(ctx, authorEmail); errorValue == nil {
			candidates = append([]string{secretHex}, candidates...)
		}
	}
	if secretHex := secretWhosePublicKeyIs(candidates, authorKey); secretHex != "" {
		return secretHex
	}
	secretHex, errorValue := service.buzzSigningSecretForPubkey(ctx, authorKey)
	if errorValue != nil {
		return ""
	}
	return secretHex
}

// conversationAdministratorSecret answers the deciding administrator's secret,
// or else the agent's, when the relay lists that key as an owner or
// administrator of the conversation, which is who the relay lets delete
// somebody else's message there. An empty answer means neither is listed.
func (service *Service) conversationAdministratorSecret(ctx context.Context, seed string, deciderEmail string, channelID string) (string, error) {
	candidates := []string{buzzidentity.Secret(seed, buzzidentity.AgentSubject)}
	if deciderSecret, errorValue := service.personBuzzSecret(ctx, deciderEmail); errorValue == nil {
		candidates = append([]string{deciderSecret}, candidates...)
	}
	relay, errorValue := service.connectToTheRelayAs(ctx, candidates[0])
	if errorValue != nil {
		return "", errorValue
	}
	defer relay.Close()
	administratorKeys, errorValue := conversationAdministratorKeys(ctx, relay, channelID)
	if errorValue != nil {
		return "", errorValue
	}
	for _, secretHex := range candidates {
		publicKey, errorValue := nostr.GetPublicKey(secretHex)
		if errorValue == nil && slices.Contains(administratorKeys, publicKey) {
			return secretHex, nil
		}
	}
	return "", nil
}

func secretWhosePublicKeyIs(secrets []string, publicKey string) string {
	for _, secretHex := range secrets {
		derived, errorValue := nostr.GetPublicKey(secretHex)
		if errorValue == nil && derived == publicKey {
			return secretHex
		}
	}
	return ""
}

// authorSecret derives the key the message was signed with. A member's key
// comes from their address alone, the way the wipe derives it, so the message
// of somebody who has since left the company can still be removed; the relay
// check that follows refuses the delete when that key did not write it.
func (service *Service) authorSecret(ctx context.Context, email string) (string, int, string) {
	seed := service.buzzKeySeed()
	if seed == "" {
		return "", http.StatusNotImplemented, "buzz key seed is not configured"
	}
	if email == "" {
		return buzzidentity.Secret(seed, buzzidentity.AgentSubject), 0, ""
	}
	secretHex, errorValue := service.personBuzzSecret(ctx, email)
	if errors.Is(errorValue, errBuzzKeySeedMissing) {
		return "", http.StatusNotImplemented, "buzz key seed is not configured"
	}
	if errorValue != nil {
		return "", http.StatusBadGateway, "the author's messenger key could not be read: " + errorValue.Error()
	}
	return secretHex, 0, ""
}

func (service *Service) deleteOneBuzzMessage(ctx context.Context, signer messageDeleteSigner, channelID string, eventID string) (buzzAdminDeletedMessage, messageDeleteRefusal) {
	deleted := buzzAdminDeletedMessage{ChannelID: channelID, EventID: eventID}
	relay, errorValue := service.connectToTheRelay(ctx)
	if errorValue != nil {
		return deleted, transientDeleteRefusal(http.StatusBadGateway, "the relay would not take a connection: "+errorValue.Error())
	}
	defer relay.Close()
	if errorValue := relay.Auth(ctx, signedWith(signer.secretHex)); errorValue != nil {
		return deleted, transientDeleteRefusal(http.StatusBadGateway, "the relay did not let the signer sign in: "+errorValue.Error())
	}
	message, isStored, errorValue := storedMessage(ctx, relay, eventID)
	if errorValue != nil {
		return deleted, transientDeleteRefusal(http.StatusBadGateway, "the relay did not answer which message "+eventID+" is: "+errorValue.Error())
	}
	if !isStored {
		return deletedEarlier(ctx, relay, deleted)
	}
	if refusal := refusalOfAMismatchedMessage(message, signer.authorKey, channelID); refusal.message != "" {
		return deleted, refusal
	}
	status, refusal := statusOfThePublishedDelete(relay, publishMessageDelete(ctx, relay, signer.secretHex, channelID, eventID))
	return deleted, transientDeleteRefusal(status, refusal)
}

func deletedEarlier(ctx context.Context, relay *nostr.Relay, deleted buzzAdminDeletedMessage) (buzzAdminDeletedMessage, messageDeleteRefusal) {
	isDeleted, errorValue := messageWasDeleted(ctx, relay, deleted.ChannelID, deleted.EventID)
	if errorValue != nil {
		return deleted, transientDeleteRefusal(http.StatusBadGateway,
			"the relay did not answer whether message "+deleted.EventID+" was deleted: "+errorValue.Error())
	}
	if !isDeleted {
		return deleted, permanentDeleteRefusal(http.StatusNotFound, "the relay holds no message "+deleted.EventID)
	}
	deleted.AlreadyGone = true
	return deleted, messageDeleteRefusal{}
}

func refusalOfAMismatchedMessage(message *nostr.Event, authorKey string, channelID string) messageDeleteRefusal {
	if channelIDOfEvent(message) != channelID {
		return permanentDeleteRefusal(http.StatusConflict, "message "+message.ID+" is not in conversation "+channelID)
	}
	if message.PubKey != authorKey {
		return permanentDeleteRefusal(http.StatusConflict, "message "+message.ID+" was not written by the author the call names")
	}
	return messageDeleteRefusal{}
}

// statusOfThePublishedDelete reads go-nostr's answer to a publish. A relay
// that is gone, or that never said OK, did not delete anything; a relay that
// is still there and answered with an error refused the delete.
func statusOfThePublishedDelete(relay *nostr.Relay, errorValue error) (int, string) {
	isConnectionLost := relay.Context().Err() != nil
	if errorValue == nil && !isConnectionLost {
		return 0, ""
	}
	if errorValue == nil || isConnectionLost || errors.Is(errorValue, context.DeadlineExceeded) || errors.Is(errorValue, context.Canceled) {
		return http.StatusBadGateway, "the relay did not answer the delete"
	}
	return http.StatusUnprocessableEntity, "the relay refused the delete: " + errorValue.Error()
}
