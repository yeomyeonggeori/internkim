package admind

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func digestOf(contents string) string {
	sum := sha256.Sum256([]byte(contents))
	return hex.EncodeToString(sum[:])
}

func askWhatIsHeld(t *testing.T, service *Service, onTheSocket bool, digests []string) (int, []string) {
	t.Helper()
	body, _ := json.Marshal(mediaHeldQuestion{Digests: digests})
	request := httptest.NewRequest(http.MethodPost, mediaHeldPath, strings.NewReader(string(body)))
	if onTheSocket {
		request = request.WithContext(context.WithValue(request.Context(), assertedRequesterListenerMark{}, assertedRequesterListenerMark{}))
	}
	recorder := httptest.NewRecorder()
	service.handleMediaHeld(recorder, request)
	var answer mediaHeldAnswer
	_ = json.Unmarshal(recorder.Body.Bytes(), &answer)
	return recorder.Code, answer.Held
}

func TestTheComputerConfirmsOnlyTheBytesItHolds(t *testing.T) {
	bucket := t.TempDir()
	attachment := "an attachment the messenger kept"
	held := digestOf(attachment)
	changed := digestOf("the bytes that were sent")
	missing := digestOf("never stored")
	write := func(name, contents string) {
		if errorValue := os.WriteFile(filepath.Join(bucket, name), []byte(contents), 0o600); errorValue != nil {
			t.Fatal(errorValue)
		}
	}
	write(held+".png", attachment)
	write(changed+".pdf", "bytes that no longer hash to their name")
	write(missing+".thumb.jpg", "never stored")
	service := &Service{Configuration: Configuration{MediaBucketPath: bucket}}

	status, answered := askWhatIsHeld(t, service, true, []string{held, changed, missing, "../../etc/passwd"})
	if status != http.StatusOK {
		t.Fatalf("asked on the relay's socket, the answer was %d", status)
	}
	if len(answered) != 1 || answered[0] != held {
		t.Fatalf("the computer confirmed %v; only %s is held with bytes that hash to its name", answered, held)
	}
}

func TestOnlyTheRelaySocketAsksWhatIsHeld(t *testing.T) {
	service := &Service{Configuration: Configuration{MediaBucketPath: t.TempDir()}}
	if status, _ := askWhatIsHeld(t, service, false, []string{digestOf("x")}); status != http.StatusForbidden {
		t.Fatalf("asked from outside the relay's socket, the answer was %d, not 403", status)
	}
}
