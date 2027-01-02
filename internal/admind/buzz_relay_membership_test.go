package admind

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/buzzidentity"
)

func serviceRecordingRelayMembershipGrants(t *testing.T) (*Service, string) {
	t.Helper()
	service := serviceWhoseRecordIsDown(t)
	directory := t.TempDir()
	grantsPath := filepath.Join(directory, "granted")
	commandPath := filepath.Join(directory, "buzz-admin")
	script := "#!/bin/sh\nwhile [ $# -gt 0 ]; do\n  if [ \"$1\" = \"--pubkey\" ]; then printf '%s\\n' \"$2\" >> " + grantsPath + "; fi\n  shift\ndone\n"
	if errorValue := os.WriteFile(commandPath, []byte(script), 0o700); errorValue != nil {
		t.Fatalf("write fake buzz-admin: %v", errorValue)
	}
	service.Configuration.BuzzAdminCommandPath = commandPath
	service.Configuration.BuzzDatabaseURL = "postgres://buzz@127.0.0.1:1/buzz?sslmode=disable"
	pointAtARelay(t, service, true)
	return service, grantsPath
}

func answerAsADirectoryNamingTheSample(t *testing.T, service *Service) {
	t.Helper()
	pointAtACompanyDirectory(t, service)
	service.HTTPClient = &http.Client{Transport: roundTripFunc(func(request *http.Request) (*http.Response, error) {
		if isTheDirectoryAsked(request) {
			return jsonResponse(http.StatusOK, `{"members":[{"memberID":"member-1","email":"sample@example.com","status":"active","isWorking":true,"canReadTheCompany":true}]}`, nil), nil
		}
		if isBlueclawPolicyGet(request) {
			return jsonResponse(http.StatusOK, `{"people":[{"personID":"p-1","emails":["sample@example.com"]}]}`, nil), nil
		}
		return nil, errors.New("nothing else answers in this test")
	})}
}

func TestAPersonTheDeviceCanNameOnBuzzIsLetOntoTheRelay(t *testing.T) {
	service, grantsPath := serviceRecordingRelayMembershipGrants(t)
	answerAsADirectoryNamingTheSample(t, service)

	_ = service.ensureMemberChannelMembership(context.Background())

	if !containsLine(readGrants(t, grantsPath), sampleRelayKey(t, service)) {
		t.Fatalf("the key the directory names must be a relay member, got %s", readGrants(t, grantsPath))
	}
}

// The messenger migrates its own database while admind is making its first
// pass, so the first grant answers `relation "communities" does not exist`. A
// pass that only lets in whoever is new lets nobody in ever again, and the
// person is named and locked out.
func TestAGrantTheRelayCouldNotTakeIsMadeAgainOnTheNextPass(t *testing.T) {
	service, grantsPath := serviceRecordingRelayMembershipGrants(t)
	answerAsADirectoryNamingTheSample(t, service)

	_ = service.ensureMemberChannelMembership(context.Background())
	_ = service.ensureMemberChannelMembership(context.Background())

	if strings.Count(readGrants(t, grantsPath), sampleRelayKey(t, service)) < 2 {
		t.Fatalf("a grant the relay could not take must be made again, got %s", readGrants(t, grantsPath))
	}
}

func readGrants(t *testing.T, grantsPath string) string {
	t.Helper()
	granted, errorValue := os.ReadFile(grantsPath)
	if errorValue != nil {
		t.Fatalf("nobody was let onto the relay at all: %v", errorValue)
	}
	return strings.TrimSpace(string(granted))
}

func sampleRelayKey(t *testing.T, service *Service) string {
	t.Helper()
	pubkey, errorValue := buzzPublicKey(service.buzzSecretForEmail(context.Background(), "sample@example.com"))
	if errorValue != nil {
		t.Fatalf("sample pubkey: %v", errorValue)
	}
	return pubkey
}

func TestRelayMembershipIsGrantedBeforeAnyRoomExists(t *testing.T) {
	service, grantsPath := serviceRecordingRelayMembershipGrants(t)
	answerAsADirectoryNamingTheSample(t, service)

	_ = service.ensureMemberChannelMembership(context.Background())

	granted, errorValue := os.ReadFile(grantsPath)
	if errorValue != nil {
		t.Fatalf("a relay with no rooms let nobody in, so nothing could ever open one: %v", errorValue)
	}
	agentPubkey, errorValue := buzzPublicKey(buzzidentity.Secret(identityTestSeed, buzzidentity.AgentSubject))
	if errorValue != nil {
		t.Fatalf("agent pubkey: %v", errorValue)
	}
	if !strings.Contains(string(granted), agentPubkey) {
		t.Fatalf("the agent must be a relay member before it can open the first room, got %s", strings.TrimSpace(string(granted)))
	}
}

func TestTheKeyWebhooksSignWithIsLetOntoTheRelayAndKept(t *testing.T) {
	service, grantsPath := serviceRecordingRelayMembershipGrants(t)
	answerAsADirectoryNamingTheSample(t, service)
	webhookPubkey, errorValue := buzzPublicKey(buzzidentity.Secret(identityTestSeed, buzzidentity.WebhookSubject))
	if errorValue != nil {
		t.Fatal(errorValue)
	}

	_ = service.ensureMemberChannelMembership(context.Background())

	granted, _ := os.ReadFile(grantsPath)
	if !strings.Contains(string(granted), webhookPubkey) {
		t.Fatalf("the relay takes no webhook's message from a key it never let in, got %s", strings.TrimSpace(string(granted)))
	}
	accounted, errorValue := service.accountedBuzzPubkeys(context.Background(), identityTestSeed)
	if errorValue != nil || !accounted[webhookPubkey] {
		t.Fatalf("a key nobody accounts for is shown out of every channel, got %v %v", accounted, errorValue)
	}
}

func TestDirectoryChangedSeatsMemberBeforeBuzzLogin(t *testing.T) {
	service, grantsPath := serviceRecordingRelayMembershipGrants(t)
	agentKeyPath := filepath.Join(t.TempDir(), "agent-key")
	if errorValue := os.WriteFile(agentKeyPath, []byte("agent-key"), 0o600); errorValue != nil {
		t.Fatalf("write agent key: %v", errorValue)
	}
	service.Configuration.CentralPlaneAppURL = "http://central.test"
	service.Configuration.CentralPlaneProjectURL = "http://supabase.test"
	service.Configuration.CentralPlanePublishableKey = "publishable-key"
	service.Configuration.CentralPlaneAgentKeyPath = agentKeyPath
	service.HTTPClient = &http.Client{Transport: roundTripFunc(func(request *http.Request) (*http.Response, error) {
		if request.URL.Path == "/api/agent/member" && request.Method == http.MethodGet {
			return jsonResponse(http.StatusOK, `{"members":[{"memberID":"member-1","email":"newcomer@example.com","name":"박예시","status":"invited","isWorking":false,"canReadTheCompany":true}]}`, nil), nil
		}
		if request.URL.Path == "/api/agent/messenger-credential" && request.Method == http.MethodPost {
			return jsonResponse(http.StatusOK, `{}`, nil), nil
		}
		if isBlueclawPolicyGet(request) {
			return jsonResponse(http.StatusOK, `{"people":[]}`, nil), nil
		}
		return jsonResponse(http.StatusOK, `{}`, nil), nil
	})}

	applyTheDirectoryUntilTheTestEnds(t, service)
	request := httptest.NewRequest(http.MethodPost, "/admin/api/directory/changed", nil)
	response := httptest.NewRecorder()
	service.handleDirectoryChanged(response, request)
	if response.Code != http.StatusAccepted {
		t.Fatalf("the door answered %d: %s", response.Code, response.Body.String())
	}

	secretHex := service.buzzSecretForEmail(context.Background(), "newcomer@example.com")
	pubkey, errorValue := buzzPublicKey(secretHex)
	if errorValue != nil {
		t.Fatalf("newcomer pubkey: %v", errorValue)
	}
	var granted []byte
	deadline := time.Now().Add(2 * time.Second)
	for !containsLine(string(granted), pubkey) && time.Now().Before(deadline) {
		time.Sleep(10 * time.Millisecond)
		granted, _ = os.ReadFile(grantsPath)
	}
	if !containsLine(string(granted), pubkey) {
		t.Fatalf("directory change must seat a newcomer before first Buzz login, got %s", strings.TrimSpace(string(granted)))
	}
}

func containsLine(content string, expected string) bool {
	for _, line := range strings.Split(content, "\n") {
		if strings.TrimSpace(line) == expected {
			return true
		}
	}
	return false
}
