package admind

import (
	"context"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync/atomic"
	"testing"

	blueclawruntime "github.com/yeomyeonggeori/internkim/internal/runtime/blueclaw"
)

type relayStandIn struct {
	hasMigrated atomic.Bool
}

func (relay *relayStandIn) ServeHTTP(response http.ResponseWriter, request *http.Request) {
	if request.URL.Path != blueclawruntime.BuzzRelayReadinessPath || !relay.hasMigrated.Load() {
		http.Error(response, "not ready", http.StatusServiceUnavailable)
		return
	}
	response.WriteHeader(http.StatusOK)
}

func pointAtARelay(t *testing.T, service *Service, hasMigrated bool) *relayStandIn {
	t.Helper()
	relay := &relayStandIn{}
	relay.hasMigrated.Store(hasMigrated)
	server := httptest.NewServer(relay)
	t.Cleanup(server.Close)
	service.Configuration.BuzzRelayURL = "ws://" + strings.TrimPrefix(server.URL, "http://")
	return relay
}

func TestAdmindOpensTheMessengerStoreOnlyOnceTheRelayHasMigratedIt(t *testing.T) {
	service := NewService(Configuration{BuzzDatabaseURL: "postgres://nobody@127.0.0.1:1/buzz"})
	relay := pointAtARelay(t, service, false)

	if _, errorValue := service.buzzDatabase(); errorValue == nil {
		t.Fatal("admind opened the messenger's database while the relay was still migrating it")
	}
	relay.hasMigrated.Store(true)
	if _, errorValue := service.buzzDatabase(); errorValue != nil {
		t.Fatalf("the relay has migrated and admind still keeps out of its database: %v", errorValue)
	}
}

func TestBuzzAdminIsNotRunWhileTheRelayIsMigrating(t *testing.T) {
	service, grantsPath := serviceRecordingRelayMembershipGrants(t)
	relay := pointAtARelay(t, service, false)
	pubkey := sampleRelayKey(t, service)

	if errorValue := service.grantRelayMembership(context.Background(), pubkey); errorValue == nil {
		t.Fatal("a grant made while the relay was migrating reported success")
	}
	if _, errorValue := os.Stat(grantsPath); errorValue == nil {
		t.Fatalf("buzz-admin wrote to the messenger's database while the relay was migrating it: %s", readGrants(t, grantsPath))
	}
	relay.hasMigrated.Store(true)
	if errorValue := service.grantRelayMembership(context.Background(), pubkey); errorValue != nil {
		t.Fatalf("grant once the relay has migrated: %v", errorValue)
	}
	if !containsLine(readGrants(t, grantsPath), pubkey) {
		t.Fatalf("the grant was not made once the relay had migrated, got %s", readGrants(t, grantsPath))
	}
}
