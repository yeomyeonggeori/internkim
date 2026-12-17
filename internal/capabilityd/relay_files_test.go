package capabilityd

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path"
	"strings"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

type fileAskedOfTheRelay struct {
	relayPath string
	requester string
	path      string
	sentAs    string
}

func aRelayHandingOverFiles(t *testing.T, asked *[]fileAskedOfTheRelay) string {
	t.Helper()
	server := httptest.NewServer(http.HandlerFunc(func(responseWriter http.ResponseWriter, request *http.Request) {
		var named map[string]string
		if errorValue := json.NewDecoder(request.Body).Decode(&named); errorValue != nil {
			t.Fatal(errorValue)
		}
		*asked = append(*asked, fileAskedOfTheRelay{relayPath: request.URL.Path, requester: named["requester"], path: named["path"], sentAs: named["sentAs"]})
		answerAsTheRelay(t, responseWriter, request.URL.Path, named["path"])
	}))
	t.Cleanup(server.Close)
	return server.URL
}

func answerAsTheRelay(t *testing.T, responseWriter http.ResponseWriter, relayPath string, namedPath string) {
	filename := path.Base(namedPath)
	if strings.Contains(namedPath, "colleague") {
		responseWriter.WriteHeader(http.StatusForbidden)
		_ = json.NewEncoder(responseWriter).Encode(map[string]string{"error": "workspace path is not accessible", "kind": "not_allowed"})
		return
	}
	switch relayPath {
	case relayFileMessengerPath:
		_ = json.NewEncoder(responseWriter).Encode(map[string]any{"attachment": keptMessengerAttachment{
			Filename: filename, ContentType: "image/png", Address: "http://media.test/media/" + filename, Digest: "digest-of-" + filename, SizeBytes: 3,
		}})
	case relayFileOpenPath:
		_ = json.NewEncoder(responseWriter).Encode(map[string]any{"file": capabilities.OpenedFile{
			Filename: filename, ContentType: "text/csv", SizeBytes: 4, Address: "http://store.test/signed/" + filename,
		}})
	default:
		t.Fatalf("the relay was asked at %s", relayPath)
	}
}

func TestAFileTheSenderMayNotReadIsNamedInTheRefusal(t *testing.T) {
	var asked []fileAskedOfTheRelay
	service := Service{Configuration: Configuration{RelayBaseURL: aRelayHandingOverFiles(t, &asked)}}

	_, errorValue := service.keptInTheMessenger(context.Background(), "owner@example.com", "/workspace/private/people/colleague/급여.xlsx", keptUnderTheRequester)

	if errorValue == nil || !strings.Contains(errorValue.Error(), "급여.xlsx") || !strings.Contains(errorValue.Error(), "not accessible") {
		t.Fatalf("the refusal names the file and why, got %v", errorValue)
	}
}

func TestNobodyToSendAsSendsNothing(t *testing.T) {
	var asked []fileAskedOfTheRelay
	service := Service{Configuration: Configuration{RelayBaseURL: aRelayHandingOverFiles(t, &asked)}}

	_, errorValue := service.openedForSending(context.Background(), "", "/workspace/clients.csv")

	if errorValue == nil || len(asked) != 0 {
		t.Fatalf("a file is sent only as somebody, got %v after asking %+v", errorValue, asked)
	}
}
