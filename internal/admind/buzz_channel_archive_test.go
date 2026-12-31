package admind

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/buzzidentity"
)

func TestOnlyAnOwnerOrAnAdministratorMayArchiveAChannel(t *testing.T) {
	cases := []struct {
		isAdministrator bool
		heldRole        string
		want            bool
	}{
		{false, "owner", true},
		{true, "", true},
		{true, "member", true},
		{false, "member", false},
		{false, "admin", false},
		{false, "", false},
	}
	for _, given := range cases {
		if got := mayArchiveChannel(given.isAdministrator, given.heldRole); got != given.want {
			t.Fatalf("administrator %v holding %q: got %v, want %v", given.isAdministrator, given.heldRole, got, given.want)
		}
	}
}

func TestAMemberSeesOnlyTheArchivedChannelsTheyOwn(t *testing.T) {
	rows := []archivedBuzzChannelRow{
		{Channel: archivedBuzzChannel{ID: "owned"}, IsOwnedByAsker: true},
		{Channel: archivedBuzzChannel{ID: "someone-elses"}, IsOwnedByAsker: false},
	}

	toAMember := archivedChannelsShownTo(false, rows)
	toAnAdministrator := archivedChannelsShownTo(true, rows)

	if len(toAMember) != 1 || toAMember[0].Channel.ID != "owned" {
		t.Fatalf("a member sees the archived channels they own and no others, got %+v", toAMember)
	}
	if len(toAnAdministrator) != 2 {
		t.Fatalf("an administrator sees every archived channel, got %+v", toAnAdministrator)
	}
}

func TestWhoArchivedIsThePersonWhoAskedAndTheSignerWhenNobodyIsNamed(t *testing.T) {
	if actor := archivingActorOf("signer", `[["h","room"],["archived","true"],["requested_by","ASKER"]]`); actor != "asker" {
		t.Fatalf("the person who asked is who archived, got %q", actor)
	}
	if actor := archivingActorOf("signer", `[["h","room"],["archived","true"]]`); actor != "signer" {
		t.Fatalf("an archiving that names nobody was done by its signer, got %q", actor)
	}
	if actor := archivingActorOf("signer", "not tags"); actor != "signer" {
		t.Fatalf("tags that cannot be read leave the signer, got %q", actor)
	}
}

func TestAnAdministratorOutsideTheRoomIsSignedForByAnOwnerInIt(t *testing.T) {
	agentSecret := buzzidentity.Secret(identityTestSeed, buzzidentity.AgentSubject)
	agentKey := derivedKey(t, buzzidentity.AgentSubject)

	if signer := signerAmongThoseInTheRoom(map[string]string{agentKey: "owner"}, agentSecret, ""); signer != agentSecret {
		t.Fatal("a room only the agent owns is signed for by the agent")
	}
	if signer := signerAmongThoseInTheRoom(map[string]string{agentKey: "admin", "person": "owner"}, agentSecret, "person-secret"); signer != "person-secret" {
		t.Fatal("an owner is preferred to an agent that only administers, because only an owner may delete")
	}
	if signer := signerAmongThoseInTheRoom(map[string]string{agentKey: "admin"}, agentSecret, ""); signer != agentSecret {
		t.Fatal("with no owner to sign as, whoever administers the room signs")
	}
	if signer := signerAmongThoseInTheRoom(map[string]string{"person": "member"}, agentSecret, ""); signer != "" {
		t.Fatal("somebody who is not in the room signs nothing")
	}
}

func TestArchivedChannelsAreReadWithWhoArchivedThemAndWhetherTheAskerOwnsThem(t *testing.T) {
	relay := disposableRelayDatabase(t)
	if _, errorValue := relay.Exec(roomShapeCreateStatement); errorValue != nil {
		t.Fatalf("create the room tables: %v", errorValue)
	}
	if _, errorValue := relay.Exec(`CREATE TABLE events (
    id bytea NOT NULL, pubkey bytea NOT NULL, kind int NOT NULL, tags jsonb NOT NULL,
    created_at timestamptz NOT NULL, channel_id uuid)`); errorValue != nil {
		t.Fatalf("create the events table: %v", errorValue)
	}
	const (
		liveRoom       = "00000000-0000-0000-0000-0000000000b1"
		ownedArchived  = "00000000-0000-0000-0000-0000000000b2"
		othersArchived = "00000000-0000-0000-0000-0000000000b3"
		deletedRoom    = "00000000-0000-0000-0000-0000000000b4"
		directRoom     = "00000000-0000-0000-0000-0000000000b5"
		circleRoom     = "00000000-0000-0000-0000-0000000000b6"
		callRoom       = "00000000-0000-0000-0000-0000000000b7"
		neverJoined    = "00000000-0000-0000-0000-0000000000b8"
	)
	agentKey := derivedKey(t, buzzidentity.AgentSubject)
	askerKey := derivedKey(t, "asker")
	holdRoom(t, relay, liveRoom, "stream", "open", "", "")
	holdRoom(t, relay, ownedArchived, "stream", "private", "now()", "")
	holdRoom(t, relay, othersArchived, "stream", "open", "yesterday", "")
	holdRoom(t, relay, deletedRoom, "stream", "open", "now()", "now()")
	holdRoom(t, relay, directRoom, "dm", "private", "now()", "")
	holdRoomOpenedBy(t, relay, circleRoom, "private", agentKey)
	holdRoom(t, relay, callRoom, "stream", "private", "now()", "")
	holdRoom(t, relay, neverJoined, "stream", "open", "2026-01-01", "")
	if _, errorValue := relay.Exec("UPDATE channels SET ttl_seconds = 3600 WHERE id = $1", callRoom); errorValue != nil {
		t.Fatalf("make the call room expire on its own: %v", errorValue)
	}
	if _, errorValue := relay.Exec("UPDATE channels SET archived_at = now() WHERE id = $1", circleRoom); errorValue != nil {
		t.Fatalf("archive the circle room: %v", errorValue)
	}
	seatInRoom(t, relay, ownedArchived, askerKey, false)
	if _, errorValue := relay.Exec("UPDATE channel_members SET role = 'owner' WHERE channel_id = $1", ownedArchived); errorValue != nil {
		t.Fatalf("raise the asker to owner: %v", errorValue)
	}
	seatInRoom(t, relay, othersArchived, askerKey, false)
	if _, errorValue := relay.Exec("UPDATE channels SET description = '지난 분기 행사' WHERE id = $1", ownedArchived); errorValue != nil {
		t.Fatalf("describe the owned channel: %v", errorValue)
	}
	signerKey := derivedKey(t, "signer")
	if _, errorValue := relay.Exec(`INSERT INTO events (id, pubkey, kind, tags, created_at, channel_id) VALUES
('\x01', decode($1, 'hex'), 9002, jsonb_build_array(jsonb_build_array('archived', 'true'), jsonb_build_array('requested_by', $2::text)), now(), $3),
('\x02', decode($1, 'hex'), 9002, jsonb_build_array(jsonb_build_array('archived', 'false')), now() + interval '1 second', $3),
('\x03', decode($1, 'hex'), 9002, jsonb_build_array(jsonb_build_array('archived', 'true')), now(), $4)`,
		signerKey, askerKey, ownedArchived, othersArchived); errorValue != nil {
		t.Fatalf("write the archiving events: %v", errorValue)
	}

	rows, errorValue := archivedBuzzChannelRows(context.Background(), relay, agentKey, askerKey)
	if errorValue != nil {
		t.Fatalf("read the archived channels: %v", errorValue)
	}

	if len(rows) != 3 || rows[0].Channel.ID != ownedArchived || rows[1].Channel.ID != othersArchived || rows[2].Channel.ID != neverJoined {
		t.Fatalf("only archived stream channels that are neither a circle's nor one that expires on its own are listed, newest first, got %+v", rows)
	}
	if !rows[0].IsOwnedByAsker || !rows[0].Channel.IsPrivate || rows[0].ArchivedByPubkey != askerKey {
		t.Fatalf("the owned channel names its owner, its privacy and who archived it, got %+v", rows[0])
	}
	if !rows[0].Channel.IsMember || rows[0].Channel.Description != "지난 분기 행사" {
		t.Fatalf("the owned channel says the asker is in it and what it was for, got %+v", rows[0])
	}
	if rows[1].IsOwnedByAsker || !rows[1].Channel.IsMember || rows[1].ArchivedByPubkey != signerKey {
		t.Fatalf("a channel the asker only sits in is not theirs, and an archiving that names nobody was done by its signer, got %+v", rows[1])
	}
	if rows[2].IsOwnedByAsker || rows[2].Channel.IsMember {
		t.Fatalf("a channel the asker was never in holds no seat of theirs, got %+v", rows[2])
	}
}

func TestAChannelArchiveRequestIsRefusedToACallerWhoNamesNobody(t *testing.T) {
	service := NewService(Configuration{})
	request := httptest.NewRequest(http.MethodPost, "/agent/api/buzz-channel-archive", strings.NewReader(`{"channelID":"00000000-0000-0000-0000-0000000000b1","action":"archive"}`))
	recorder := httptest.NewRecorder()

	service.handleBuzzChannelArchive(recorder, request)

	if recorder.Code != http.StatusForbidden {
		t.Fatalf("a caller who names no requester must be refused, got %d", recorder.Code)
	}
}

func TestOnlyTheThreeArchiveActionsAreKnown(t *testing.T) {
	for _, action := range []string{"archive", "restore", "delete"} {
		if !isChannelArchiveAction(action) {
			t.Fatalf("%q is an archive action", action)
		}
	}
	if isChannelArchiveAction("purge") || isChannelArchiveAction("") {
		t.Fatal("an unknown action must not be taken")
	}
}
