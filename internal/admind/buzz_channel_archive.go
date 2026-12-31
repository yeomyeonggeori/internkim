package admind

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/buzzidentity"
	"github.com/yeomyeonggeori/internkim/internal/relaypublish"
)

const (
	channelArchiveActionArchive = "archive"
	channelArchiveActionRestore = "restore"
	channelArchiveActionDelete  = "delete"
)

const archivableChannelQuery = `
SELECT c.archived_at IS NOT NULL FROM channels c
WHERE c.id = $1::uuid AND c.channel_type = 'stream' AND c.deleted_at IS NULL AND c.ttl_seconds IS NULL
  AND NOT (c.visibility = 'private' AND c.created_by = decode($2, 'hex'))`

const archivedChannelsQuery = `
SELECT c.id::text, c.name, COALESCE(c.description, ''), c.visibility = 'private', c.archived_at,
  COALESCE(archiving.signer, ''), COALESCE(archiving.tags, '[]'),
  asker.role IS NOT NULL, COALESCE(asker.role = 'owner', false)
FROM channels c
LEFT JOIN LATERAL (
  SELECT m.role::text AS role FROM channel_members m
  WHERE m.channel_id = c.id AND m.removed_at IS NULL AND m.pubkey = decode($2, 'hex')
  LIMIT 1) asker ON true
LEFT JOIN LATERAL (
  SELECT encode(e.pubkey, 'hex') AS signer, e.tags::text AS tags FROM events e
  WHERE e.kind = 9002 AND e.channel_id = c.id AND e.tags @> '[["archived","true"]]'::jsonb
  ORDER BY e.created_at DESC LIMIT 1) archiving ON true
WHERE c.archived_at IS NOT NULL AND c.deleted_at IS NULL AND c.channel_type = 'stream' AND c.ttl_seconds IS NULL
  AND NOT (c.visibility = 'private' AND c.created_by = decode($1, 'hex'))
ORDER BY c.archived_at DESC`

type archivedBuzzChannel struct {
	ID             string `json:"id"`
	Name           string `json:"name"`
	Description    string `json:"description,omitempty"`
	IsPrivate      bool   `json:"isPrivate"`
	IsMember       bool   `json:"isMember"`
	ArchivedByName string `json:"archivedByName"`
	ArchivedAt     string `json:"archivedAt"`
}

type archivedBuzzChannelRow struct {
	Channel          archivedBuzzChannel
	ArchivedByPubkey string
	IsOwnedByAsker   bool
}

type channelArchiveAsker struct {
	Pubkey          string
	Secret          string
	IsAdministrator bool
}

type channelArchiveRefusal struct {
	Status int
	Reason string
}

func (refusal *channelArchiveRefusal) Error() string {
	return refusal.Reason
}

func refuseChannelArchive(status int, reason string) *channelArchiveRefusal {
	return &channelArchiveRefusal{Status: status, Reason: reason}
}

func mayArchiveChannel(isAdministrator bool, heldRole string) bool {
	return isAdministrator || heldRole == buzzChannelOwnerRole
}

func archivedChannelsShownTo(isAdministrator bool, rows []archivedBuzzChannelRow) []archivedBuzzChannelRow {
	shown := make([]archivedBuzzChannelRow, 0, len(rows))
	for _, row := range rows {
		if isAdministrator || row.IsOwnedByAsker {
			shown = append(shown, row)
		}
	}
	return shown
}

func archivingActorOf(signerPubkey string, tagsDocument string) string {
	var tags [][]string
	if errorValue := json.Unmarshal([]byte(tagsDocument), &tags); errorValue != nil {
		return signerPubkey
	}
	for _, tag := range tags {
		if len(tag) >= 2 && tag[0] == relaypublish.ArchiveRequesterTag && strings.TrimSpace(tag[1]) != "" {
			return strings.ToLower(strings.TrimSpace(tag[1]))
		}
	}
	return signerPubkey
}

func archivedBuzzChannelRows(ctx context.Context, relay *sql.DB, agentPubkey string, askerPubkey string) ([]archivedBuzzChannelRow, error) {
	rows, errorValue := relay.QueryContext(ctx, archivedChannelsQuery, agentPubkey, askerPubkey)
	if errorValue != nil {
		return nil, errorValue
	}
	defer rows.Close()
	archived := []archivedBuzzChannelRow{}
	for rows.Next() {
		var row archivedBuzzChannelRow
		var archivedAt time.Time
		var signerPubkey, tagsDocument string
		if errorValue := rows.Scan(&row.Channel.ID, &row.Channel.Name, &row.Channel.Description, &row.Channel.IsPrivate, &archivedAt, &signerPubkey, &tagsDocument, &row.Channel.IsMember, &row.IsOwnedByAsker); errorValue != nil {
			return nil, errorValue
		}
		row.Channel.ArchivedAt = archivedAt.UTC().Format(time.RFC3339)
		row.ArchivedByPubkey = archivingActorOf(signerPubkey, tagsDocument)
		archived = append(archived, row)
	}
	return archived, rows.Err()
}

func (service *Service) memberNamesByBuzzPubkey(ctx context.Context) map[string]string {
	namesByEmail := map[string]string{}
	records, errorValue := service.currentUserRecords(ctx)
	if errorValue == nil {
		for _, record := range records {
			namesByEmail[strings.ToLower(strings.TrimSpace(record.Email))] = strings.TrimSpace(record.Name)
		}
	}
	names := map[string]string{}
	members, errorValue := service.memberBuzzMembers(ctx)
	if errorValue != nil {
		return names
	}
	for _, member := range members {
		name := namesByEmail[strings.ToLower(strings.TrimSpace(member.Email))]
		if name == "" {
			name = member.Email
		}
		names[member.Pubkey] = name
	}
	return names
}

func (service *Service) channelArchiveAsker(ctx context.Context, requesterEmail string) (channelArchiveAsker, error) {
	secret, errorValue := service.personBuzzSecret(ctx, requesterEmail)
	if errorValue != nil {
		return channelArchiveAsker{}, refuseChannelArchive(http.StatusForbidden, "the person asking has no messenger key: "+errorValue.Error())
	}
	pubkey, errorValue := buzzPublicKey(secret)
	if errorValue != nil {
		return channelArchiveAsker{}, refuseChannelArchive(http.StatusForbidden, "the person asking has no messenger key: "+errorValue.Error())
	}
	isAdministrator := service.buzzAdminEmails(ctx)[strings.ToLower(strings.TrimSpace(requesterEmail))]
	return channelArchiveAsker{Pubkey: pubkey, Secret: secret, IsAdministrator: isAdministrator}, nil
}

func (service *Service) agentBuzzPubkey() (string, error) {
	seed := service.buzzKeySeed()
	if seed == "" {
		return "", refuseChannelArchive(http.StatusServiceUnavailable, "this device holds no messenger key seed")
	}
	agentPubkey, errorValue := buzzPublicKey(buzzidentity.Secret(seed, buzzidentity.AgentSubject))
	if errorValue != nil {
		return "", refuseChannelArchive(http.StatusServiceUnavailable, "the agent has no messenger key: "+errorValue.Error())
	}
	return agentPubkey, nil
}

func (service *Service) archivedChannelsFor(ctx context.Context, requesterEmail string) ([]archivedBuzzChannel, error) {
	relay, errorValue := service.buzzDatabase()
	if errorValue != nil {
		return nil, refuseChannelArchive(http.StatusServiceUnavailable, "the relay database cannot be reached: "+errorValue.Error())
	}
	agentPubkey, errorValue := service.agentBuzzPubkey()
	if errorValue != nil {
		return nil, errorValue
	}
	asker, errorValue := service.channelArchiveAsker(ctx, requesterEmail)
	if errorValue != nil {
		return nil, errorValue
	}
	rows, errorValue := archivedBuzzChannelRows(ctx, relay, agentPubkey, asker.Pubkey)
	if errorValue != nil {
		return nil, refuseChannelArchive(http.StatusServiceUnavailable, "the archived channels could not be read: "+errorValue.Error())
	}
	names := service.memberNamesByBuzzPubkey(ctx)
	channels := []archivedBuzzChannel{}
	for _, row := range archivedChannelsShownTo(asker.IsAdministrator, rows) {
		row.Channel.ArchivedByName = names[row.ArchivedByPubkey]
		channels = append(channels, row.Channel)
	}
	return channels, nil
}

func (service *Service) channelArchiveSigner(ctx context.Context, heldRoles map[string]string, asker channelArchiveAsker) string {
	if heldRoles[asker.Pubkey] == buzzChannelOwnerRole {
		return asker.Secret
	}
	seed := service.buzzKeySeed()
	roomActorSecret := service.buzzRoomActorSecret(ctx, heldRoles, seed)
	return signerAmongThoseInTheRoom(heldRoles, roomActorSecret, service.ownerSecretFor(ctx, heldRoles))
}

func signerAmongThoseInTheRoom(heldRoles map[string]string, roomActorSecret string, ownerSecret string) string {
	roomActorPubkey, errorValue := buzzPublicKey(roomActorSecret)
	if errorValue != nil {
		return ownerSecret
	}
	if heldRoles[roomActorPubkey] == buzzChannelOwnerRole || (ownerSecret == "" && isElevatedBuzzRole(heldRoles[roomActorPubkey])) {
		return roomActorSecret
	}
	return ownerSecret
}

func (service *Service) changeChannelArchive(ctx context.Context, requesterEmail string, channelID string, action string) error {
	relay, errorValue := service.buzzDatabase()
	if errorValue != nil {
		return refuseChannelArchive(http.StatusServiceUnavailable, "the relay database cannot be reached: "+errorValue.Error())
	}
	agentPubkey, errorValue := service.agentBuzzPubkey()
	if errorValue != nil {
		return errorValue
	}
	var isArchived bool
	errorValue = relay.QueryRowContext(ctx, archivableChannelQuery, channelID, agentPubkey).Scan(&isArchived)
	if errors.Is(errorValue, sql.ErrNoRows) {
		return refuseChannelArchive(http.StatusNotFound, "no channel by that id can be archived")
	}
	if errorValue != nil {
		return refuseChannelArchive(http.StatusBadRequest, "the channel could not be read: "+errorValue.Error())
	}
	asker, errorValue := service.channelArchiveAsker(ctx, requesterEmail)
	if errorValue != nil {
		return errorValue
	}
	heldRoles, errorValue := buzzChannelMemberRoles(ctx, relay, channelID)
	if errorValue != nil {
		return refuseChannelArchive(http.StatusServiceUnavailable, "who is in the channel could not be read: "+errorValue.Error())
	}
	if !mayArchiveChannel(asker.IsAdministrator, heldRoles[asker.Pubkey]) {
		return refuseChannelArchive(http.StatusForbidden, "only an owner of the channel or a company administrator may archive, restore or delete it")
	}
	if action != channelArchiveActionArchive && !isArchived {
		return refuseChannelArchive(http.StatusConflict, "the channel is not archived")
	}
	if action == channelArchiveActionArchive && isArchived {
		return nil
	}
	signerSecret := service.channelArchiveSigner(ctx, heldRoles, asker)
	if signerSecret == "" {
		return refuseChannelArchive(http.StatusConflict, "this device can sign as no owner of the channel")
	}
	return service.publishChannelArchiveChange(ctx, signerSecret, channelID, action, asker.Pubkey)
}

func (service *Service) publishChannelArchiveChange(ctx context.Context, signerSecret string, channelID string, action string, askerPubkey string) error {
	publisher, errorValue := service.connectToTheRelayOnceItAnswers(ctx, signerSecret)
	if errorValue != nil {
		return refuseChannelArchive(http.StatusBadGateway, "the relay would not take a connection: "+errorValue.Error())
	}
	defer publisher.Close()
	if action == channelArchiveActionDelete {
		errorValue = publisher.DeleteChannel(ctx, signerSecret, channelID)
	} else {
		errorValue = publisher.SetChannelArchived(ctx, signerSecret, channelID, action == channelArchiveActionArchive, askerPubkey)
	}
	if errorValue != nil {
		return refuseChannelArchive(http.StatusBadGateway, "the relay refused the change: "+errorValue.Error())
	}
	return nil
}

func isChannelArchiveAction(action string) bool {
	return action == channelArchiveActionArchive || action == channelArchiveActionRestore || action == channelArchiveActionDelete
}

func writeChannelArchiveFailure(responseWriter http.ResponseWriter, failure error) {
	var refusal *channelArchiveRefusal
	if errors.As(failure, &refusal) {
		http.Error(responseWriter, refusal.Reason, refusal.Status)
		return
	}
	http.Error(responseWriter, failure.Error(), http.StatusInternalServerError)
}

func (service *Service) handleBuzzChannelArchive(responseWriter http.ResponseWriter, request *http.Request) {
	if request.Method != http.MethodGet && request.Method != http.MethodPost {
		http.Error(responseWriter, "archived channels are read with GET and changed with POST", http.StatusMethodNotAllowed)
		return
	}
	requesterEmail := service.actorEmailAllowingAssertedRequester(request)
	if requesterEmail == "" {
		http.Error(responseWriter, "a channel archive request names the person who asks", http.StatusForbidden)
		return
	}
	if !service.canWriteToBuzzRelay() {
		http.Error(responseWriter, "this device cannot write to the buzz relay", http.StatusNotImplemented)
		return
	}
	if request.Method == http.MethodGet {
		channels, errorValue := service.archivedChannelsFor(request.Context(), requesterEmail)
		if errorValue != nil {
			writeChannelArchiveFailure(responseWriter, errorValue)
			return
		}
		service.writeJSON(responseWriter, map[string]any{"channels": channels})
		return
	}
	var asked struct {
		ChannelID string `json:"channelID"`
		Action    string `json:"action"`
	}
	if errorValue := json.NewDecoder(request.Body).Decode(&asked); errorValue != nil || strings.TrimSpace(asked.ChannelID) == "" || !isChannelArchiveAction(asked.Action) {
		http.Error(responseWriter, "a channel archive change names channelID and an action of archive, restore or delete", http.StatusBadRequest)
		return
	}
	if errorValue := service.changeChannelArchive(request.Context(), requesterEmail, strings.TrimSpace(asked.ChannelID), asked.Action); errorValue != nil {
		writeChannelArchiveFailure(responseWriter, errorValue)
		return
	}
	service.writeJSON(responseWriter, map[string]any{})
}
