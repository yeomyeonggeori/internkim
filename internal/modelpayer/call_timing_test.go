package modelpayer

import (
	"bytes"
	"log"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestACallThroughTheModelRouteLogsHowItsTimeWasSpent(t *testing.T) {
	upstream := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, _ *http.Request) {
		writer.Header().Set("Server-Timing", "admission;dur=12, upstream;dur=34")
		writer.Header().Set("Content-Type", "application/json")
		_, _ = writer.Write([]byte(`{"choices":[]}`))
	}))
	defer upstream.Close()
	keyPath := filepath.Join(t.TempDir(), "openrouter-key")
	if errorValue := os.WriteFile(keyPath, []byte("sk-or-sample"), 0o600); errorValue != nil {
		t.Fatal(errorValue)
	}
	router := NewRouter(Configuration{CompanyKeyPath: keyPath, OpenRouterOrigin: upstream.URL})
	router.isAnswered = true
	close(router.rulesRead)
	logged := &bytes.Buffer{}
	log.SetOutput(logged)
	defer log.SetOutput(os.Stderr)

	response := httptest.NewRecorder()
	router.ServeHTTP(response, httptest.NewRequest(http.MethodPost, "/api/alpha/decisions", strings.NewReader(`{"questions":{}}`)))

	if response.Code != http.StatusOK {
		t.Fatalf("expected the call to pass through, got %d", response.Code)
	}
	line := logged.String()
	for _, part := range []string{"model_route.call_timing: path=/api/alpha/decisions status=200", "reused=false", `server_timing="admission;dur=12, upstream;dur=34"`} {
		if !strings.Contains(line, part) {
			t.Fatalf("expected %q in the call's timing, got %s", part, line)
		}
	}
}
