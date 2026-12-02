package admind

import (
	"context"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"sync"
	"testing"

	"github.com/coder/websocket"
	nostr "github.com/nbd-wtf/go-nostr"

	"github.com/yeomyeonggeori/internkim/internal/buzzidentity"
	"github.com/yeomyeonggeori/internkim/internal/relaypublish"
)

const archivedChannelUnderTest = "11111111-2222-4333-8444-555555555555"

type channelChangesHeardByTheRelay struct {
	mutex sync.Mutex
	kinds []int
}

func (heard *channelChangesHeardByTheRelay) record(kind int) {
	heard.mutex.Lock()
	defer heard.mutex.Unlock()
	heard.kinds = append(heard.kinds, kind)
}

func (heard *channelChangesHeardByTheRelay) all() []int {
	heard.mutex.Lock()
	defer heard.mutex.Unlock()
	return slices.Clone(heard.kinds)
}

func relayRefusingKind(t *testing.T, refusedKind int) (*httptest.Server, *channelChangesHeardByTheRelay) {
	t.Helper()
	heard := &channelChangesHeardByTheRelay{}
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		connection, errorValue := websocket.Accept(writer, request, nil)
		if errorValue != nil {
			return
		}
		defer connection.CloseNow()
		ctx := request.Context()
		_ = connection.Write(ctx, websocket.MessageText, []byte(`["AUTH","challenge-1"]`))
		for {
			_, message, errorValue := connection.Read(ctx)
			if errorValue != nil {
				return
			}
			var event nostr.Event
			switch received := nostr.ParseMessage(string(message)).(type) {
			case *nostr.AuthEnvelope:
				event = received.Event
			case *nostr.EventEnvelope:
				event = received.Event
				heard.record(event.Kind)
			default:
				continue
			}
			answer := nostr.OKEnvelope{EventID: event.ID, OK: true}
			if event.Kind == refusedKind {
				answer = nostr.OKEnvelope{EventID: event.ID, OK: false, Reason: "invalid: refused for the test"}
			}
			encoded, _ := answer.MarshalJSON()
			_ = connection.Write(ctx, websocket.MessageText, encoded)
		}
	}))
	t.Cleanup(server.Close)
	return server, heard
}

func deleteTheArchivedChannelThrough(t *testing.T, relayServer *httptest.Server) error {
	t.Helper()
	service, _ := serviceRecordingRelayMembershipGrants(t)
	service.Configuration.BuzzRelayURL = strings.Replace(relayServer.URL, "http://", "ws://", 1)
	signerSecret := buzzidentity.Secret(identityTestSeed, buzzidentity.AgentSubject)
	askerPubkey := derivedKey(t, buzzidentity.AgentSubject)
	return service.publishChannelArchiveChange(context.Background(), signerSecret, archivedChannelUnderTest, channelArchiveActionDelete, askerPubkey)
}

func TestDeletingAnArchivedChannelNeverRestoresIt(t *testing.T) {
	relayServer, heard := relayRefusingKind(t, 0)

	if errorValue := deleteTheArchivedChannelThrough(t, relayServer); errorValue != nil {
		t.Fatalf("delete the archived channel: %v", errorValue)
	}

	if kinds := heard.all(); !slices.Equal(kinds, []int{relaypublish.DeleteChannelKind}) {
		t.Fatalf("a delete is the one request that deletes, the relay heard kinds %v", kinds)
	}
}

func TestADeleteTheRelayRefusesLeavesTheChannelArchived(t *testing.T) {
	relayServer, heard := relayRefusingKind(t, relaypublish.DeleteChannelKind)

	if errorValue := deleteTheArchivedChannelThrough(t, relayServer); errorValue == nil {
		t.Fatal("a delete the relay refused must be reported as a failure")
	}

	if slices.Contains(heard.all(), relaypublish.EditMetadataKind) {
		t.Fatalf("a refused delete must not have restored the channel first, the relay heard kinds %v", heard.all())
	}
}
