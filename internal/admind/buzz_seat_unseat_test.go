package admind

import (
	"context"
	"slices"
	"strings"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/buzzidentity"
	"github.com/yeomyeonggeori/internkim/internal/relaypublish"
)

const roomASeatIsTakenFrom = "22222222-3333-4444-8555-666666666666"

func TestASeatIsTakenBackThroughTheRelay(t *testing.T) {
	relayServer, heard := relayRefusingKind(t, -1)
	service, _ := serviceRecordingRelayMembershipGrants(t)
	service.Configuration.BuzzRelayURL = strings.Replace(relayServer.URL, "http://", "ws://", 1)
	connections := service.newBuzzActorConnections()
	defer connections.closeAll()
	strangerKey := derivedKey(t, versionedSubject("stranger@example.com", 1))
	heldRoles := map[string]string{
		derivedKey(t, buzzidentity.BootstrapSubject): "owner",
		strangerKey: "member",
	}
	absentKey := derivedKey(t, versionedSubject("absent@example.com", 1))

	removed, errorValue := service.unseatFromRoom(context.Background(), connections, roomASeatIsTakenFrom, heldRoles, []string{strangerKey, absentKey}, identityTestSeed)

	if errorValue != nil {
		t.Fatalf("unseat: %v", errorValue)
	}
	if removed != 1 {
		t.Fatalf("only the seat the room holds is taken back, removed %d", removed)
	}
	if kinds := heard.all(); !slices.Equal(kinds, []int{relaypublish.RemoveMemberKind}) {
		t.Fatalf("the relay changes who is in a room and rewrites its roster in one step, so it hears the removal: got kinds %v", kinds)
	}
}

func TestASeatTheRelayRefusesIsReportedAndNotCounted(t *testing.T) {
	relayServer, _ := relayRefusingKind(t, relaypublish.RemoveMemberKind)
	service, _ := serviceRecordingRelayMembershipGrants(t)
	service.Configuration.BuzzRelayURL = strings.Replace(relayServer.URL, "http://", "ws://", 1)
	connections := service.newBuzzActorConnections()
	defer connections.closeAll()
	strangerKey := derivedKey(t, versionedSubject("stranger@example.com", 1))
	heldRoles := map[string]string{strangerKey: "member"}

	removed, errorValue := service.unseatFromRoom(context.Background(), connections, roomASeatIsTakenFrom, heldRoles, []string{strangerKey}, identityTestSeed)

	if errorValue == nil || removed != 0 {
		t.Fatalf("a refused removal is a refusal, got removed %d and error %v", removed, errorValue)
	}
}
