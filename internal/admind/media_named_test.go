package admind

import (
	"context"
	"net/http"
	"net/http/httptest"
	"slices"
	"testing"
)

func TestAMessageNamesTheBytesOfEachFileItCarries(t *testing.T) {
	byAddress := digestOf("a picture")
	byHash := digestOf("a document")
	tags := `[["h","room"],
		["imeta","url https://buzz.example.test/media/` + byAddress + `.png","m image/png","x ` + digestOf("ignored") + `"],
		["imeta","url https://elsewhere.example.test/files/report.pdf","x ` + byHash + `"],
		["imeta","url https://elsewhere.example.test/files/no-hash.pdf"],
		["imeta","m text/plain"],
		["e","` + byHash + `"]]`

	named, errorValue := attachmentDigestsOfTags(tags)
	if errorValue != nil {
		t.Fatalf("readable tags were refused: %v", errorValue)
	}

	if !slices.Equal(named, []string{byAddress, byHash}) {
		t.Fatalf("a message names %v; the media address names its bytes first, its hash otherwise, and nothing else is a file", named)
	}
	if _, errorValue := attachmentDigestsOfTags("not tags"); errorValue == nil {
		t.Fatal("tags that cannot be read must stop the count, or the attachments of that message would be let go")
	}
}

func askWhatIsNamed(t *testing.T, service *Service, onTheSocket bool) int {
	t.Helper()
	request := httptest.NewRequest(http.MethodGet, mediaNamedPath, nil)
	if onTheSocket {
		request = request.WithContext(context.WithValue(request.Context(), assertedRequesterListenerMark{}, assertedRequesterListenerMark{}))
	}
	recorder := httptest.NewRecorder()
	service.handleMediaNamed(recorder, request)
	return recorder.Code
}

func TestAMessengerThatCannotBeReadNamesNothing(t *testing.T) {
	if status := askWhatIsNamed(t, &Service{}, true); status != http.StatusServiceUnavailable {
		t.Fatalf("with no messenger database the answer was %d, not 503, so the relay could have sent an empty list", status)
	}
}

func TestOnlyTheRelaySocketAsksWhatMessagesName(t *testing.T) {
	if status := askWhatIsNamed(t, &Service{}, false); status != http.StatusForbidden {
		t.Fatalf("asked from outside the relay's socket, the answer was %d, not 403", status)
	}
}
