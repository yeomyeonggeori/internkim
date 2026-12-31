package box

import (
	"context"
	"encoding/json"
	"net"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
	"time"
)

func planeListeningOnBothFamilies(t *testing.T, families *[]string, codesAskedFor *int) string {
	t.Helper()
	listener, errorValue := net.Listen("tcp4", "127.0.0.1:0")
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	_, port, _ := net.SplitHostPort(listener.Addr().String())
	listenerIPv6, errorValue := net.Listen("tcp6", "[::1]:"+port)
	if errorValue != nil {
		t.Skipf("this computer has no IPv6 loopback: %v", errorValue)
	}
	handler := http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		if strings.HasPrefix(request.RemoteAddr, "[") {
			*families = append(*families, overIPv6)
		} else {
			*families = append(*families, overIPv4)
		}
		var body struct {
			WantsPairingCode bool `json:"wantsPairingCode"`
		}
		json.NewDecoder(request.Body).Decode(&body)
		if !body.WantsPairingCode {
			writer.Write([]byte(`{"isClaimed":false}`))
			return
		}
		*codesAskedFor++
		json.NewEncoder(writer).Encode(map[string]any{
			"pairingCode":          "ABCD-EFGH",
			"pairingCodeExpiresAt": time.Now().Add(15 * time.Minute).UTC().Format(time.RFC3339Nano),
		})
	})
	for _, each := range []net.Listener{listener, listenerIPv6} {
		server := httptest.NewUnstartedServer(handler)
		server.Listener.Close()
		server.Listener = each
		server.Start()
		t.Cleanup(server.Close)
	}
	return "http://localhost:" + port
}

func TestAnEmptyBoxAnnouncesOverIPv6AndIPv4WithOneCode(t *testing.T) {
	families := []string{}
	codesAskedFor := 0
	daemon, _ := daemonFor(t, &fakePlane{}, &installs{})
	daemon.Client = Client{AppURL: planeListeningOnBothFamilies(t, &families, &codesAskedFor)}
	identity, errorValue := LoadOrCreateIdentity(identityPathIn(daemon.Places.StateDirectoryPath))
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	if errorValue := daemon.announceOverEachFamily(context.Background(), identity, LocalPage{}); errorValue != nil {
		t.Fatal(errorValue)
	}
	if !slices.Equal(families, []string{overIPv6, overIPv4}) {
		t.Fatalf("the box announced over %q, want both address families", families)
	}
	if codesAskedFor != 1 {
		t.Fatalf("the box asked for %d codes, want one shared by both announcements", codesAskedFor)
	}
}

func TestAnEmptyBoxThatReachesThePlaneOverNeitherFamilySaysSo(t *testing.T) {
	daemon, _ := daemonFor(t, &fakePlane{}, &installs{})
	listener, errorValue := net.Listen("tcp4", "127.0.0.1:0")
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	daemon.Client = Client{AppURL: "http://" + listener.Addr().String()}
	listener.Close()
	identity, errorValue := LoadOrCreateIdentity(identityPathIn(daemon.Places.StateDirectoryPath))
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	if errorValue := daemon.announceOverEachFamily(context.Background(), identity, LocalPage{}); errorValue == nil {
		t.Fatal("a box that reached the central plane over no address family reported success")
	}
}
