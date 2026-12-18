package admind

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"

	nostr "github.com/nbd-wtf/go-nostr"
)

const (
	buzzStreamMessageKind = 9
	buzzDeleteMessageKind = 9005
)

type buzzAdminWipeRequest struct {
	Email string `json:"email"`
}

type buzzAdminWipeResponse struct {
	Email             string `json:"email"`
	BuzzDeleted       int    `json:"buzzDeleted"`
	MattermostDeleted int    `json:"mattermostDeleted"`
}

// handleBuzzAdminWipe deletes every message a person authored, on Buzz and on
// Mattermost, as an explicit, confirmed admin action — for offboarding or a
// deletion request. It does not mint a new identity (the deterministic scheme
// would re-derive the same key); rotating to a fresh key needs per-user key
// versioning, which is a separate change.
func (service *Service) handleBuzzAdminWipe(responseWriter http.ResponseWriter, request *http.Request) {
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
	var payload buzzAdminWipeRequest
	if errorValue := json.NewDecoder(request.Body).Decode(&payload); errorValue != nil {
		http.Error(responseWriter, "invalid request", http.StatusBadRequest)
		return
	}
	email := strings.ToLower(strings.TrimSpace(payload.Email))
	if email == "" {
		http.Error(responseWriter, "email is required", http.StatusBadRequest)
		return
	}

	secretHex, errorValue := service.personBuzzSecret(request.Context(), email)
	if errors.Is(errorValue, errBuzzKeySeedMissing) {
		http.Error(responseWriter, "buzz key seed is not configured", http.StatusNotImplemented)
		return
	}
	if errorValue != nil {
		http.Error(responseWriter, "buzz_wipe_failed", http.StatusInternalServerError)
		return
	}
	buzzDeleted, errorValue := service.wipeBuzzMessages(request.Context(), secretHex)
	if errorValue != nil {
		http.Error(responseWriter, "buzz_wipe_failed", http.StatusBadGateway)
		return
	}
	mattermostDeleted := service.wipeMattermostMessages(request.Context(), email)

	service.writeJSON(responseWriter, buzzAdminWipeResponse{
		Email:             email,
		BuzzDeleted:       buzzDeleted,
		MattermostDeleted: mattermostDeleted,
	})
}

func (service *Service) wipeBuzzMessages(ctx context.Context, secretHex string) (int, error) {
	pubkey, errorValue := nostr.GetPublicKey(secretHex)
	if errorValue != nil {
		return 0, errorValue
	}
	relay, errorValue := service.connectToTheRelayAs(ctx, secretHex)
	if errorValue != nil {
		return 0, errorValue
	}
	defer relay.Close()

	events, errorValue := relay.QuerySync(ctx, nostr.Filter{
		Kinds:   []int{buzzStreamMessageKind},
		Authors: []string{pubkey},
	})
	if errorValue != nil {
		return 0, errorValue
	}
	deleted := 0
	for _, event := range events {
		if publishMessageDelete(ctx, relay, secretHex, channelIDOfEvent(event), event.ID) == nil {
			deleted++
		}
	}
	return deleted, nil
}

func (service *Service) connectToTheRelayAs(ctx context.Context, secretHex string) (*nostr.Relay, error) {
	relay, errorValue := service.connectToTheRelay(ctx)
	if errorValue != nil {
		return nil, errorValue
	}
	_ = relay.Auth(ctx, signedWith(secretHex))
	return relay, nil
}

func (service *Service) connectToTheRelay(ctx context.Context) (*nostr.Relay, error) {
	relayURL := service.buzzRelayEffectiveURL()
	if relayURL == "" {
		return nil, errors.New("buzz relay URL is not configured")
	}
	relay, errorValue := nostr.RelayConnect(ctx, relayURL)
	if errorValue != nil {
		return nil, errorValue
	}
	time.Sleep(700 * time.Millisecond)
	return relay, nil
}

func signedWith(secretHex string) func(event *nostr.Event) error {
	return func(event *nostr.Event) error { return event.Sign(secretHex) }
}

func publishMessageDelete(ctx context.Context, relay *nostr.Relay, secretHex string, channelID string, eventID string) error {
	deleteEvent := nostr.Event{
		CreatedAt: nostr.Now(),
		Kind:      buzzDeleteMessageKind,
		Tags:      nostr.Tags{nostr.Tag{"h", channelID}, nostr.Tag{"e", eventID}},
	}
	if errorValue := deleteEvent.Sign(secretHex); errorValue != nil {
		return errorValue
	}
	return relay.Publish(ctx, deleteEvent)
}

func channelIDOfEvent(event *nostr.Event) string {
	for _, tag := range event.Tags {
		if len(tag) >= 2 && tag[0] == "h" {
			return tag[1]
		}
	}
	return ""
}

func (service *Service) wipeMattermostMessages(ctx context.Context, email string) int {
	token, errorValue := service.mattermostAdmin().AdminToken(ctx)
	if errorValue != nil {
		return 0
	}
	userRecord, found, errorValue := service.mattermostAdmin().FindUserByEmail(ctx, token, email)
	if errorValue != nil || !found {
		return 0
	}
	database, errorValue := service.openBridgeMapDatabase(ctx)
	if errorValue != nil {
		return 0
	}
	defer database.Close()
	channels, errorValue := service.listBridgeChannels(ctx, database, "mattermost")
	if errorValue != nil {
		return 0
	}
	deleted := 0
	for _, channel := range channels {
		posts, errorValue := service.fetchMattermostChannelPostsSince(ctx, token, channel.ExternalChannelID, 0)
		if errorValue != nil {
			continue
		}
		for _, post := range posts {
			if post.UserID != userRecord.ID || post.DeleteAt != 0 {
				continue
			}
			if errorValue := service.mattermostAdmin().Request(ctx, http.MethodDelete, "/api/v4/posts/"+post.ID, token, nil, nil); errorValue == nil {
				deleted++
			}
		}
	}
	return deleted
}
