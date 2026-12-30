package admind

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/llmbackend"
)

func TestLLMFailureEvidenceIsReadOnTheHostItselfAndPreservesDocument(t *testing.T) {
	workspacePath := t.TempDir()
	_, capture := llmbackend.NewExchangeCapture(nil)
	identifier, errorValue := llmbackend.WriteFailureEvidence(workspacePath, map[string]string{"prompt": "private test request"}, capture)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	service := NewService(Configuration{BlueclawWorkspacePath: workspacePath})
	seatAdministratorInTheCompanyForTest(t, service, "admin@example.com")
	for name, asked := range map[string]struct {
		remoteAddress string
		email         string
		isAnswered    bool
	}{
		"nobody signed in":        {"198.51.100.10:443", "", false},
		"a remote administrator":  {"198.51.100.10:443", "admin@example.com", false},
		"somebody on the machine": {"127.0.0.1:52000", "", true},
	} {
		request := httptest.NewRequest(http.MethodGet, "/admin/api/diagnostics/llm-failure?id="+identifier, nil)
		request.RemoteAddr = asked.remoteAddress
		if asked.email != "" {
			request.Header.Set("Cf-Access-Authenticated-User-Email", asked.email)
		}
		response := httptest.NewRecorder()
		service.router().ServeHTTP(response, request)
		if (response.Code == http.StatusOK) != asked.isAnswered || strings.Contains(response.Body.String(), "private test request") != asked.isAnswered {
			t.Fatalf("%s was answered %d %s", name, response.Code, response.Body.String())
		}
		if asked.isAnswered && response.Header().Get("Cache-Control") != "no-store" {
			t.Fatalf("the evidence may be cached: %v", response.Header())
		}
	}
	information, errorValue := os.Stat(filepath.Join(llmbackend.FailureEvidenceDirectory(workspacePath), identifier+".json"))
	if errorValue != nil || information.Mode().Perm() != 0600 {
		t.Fatalf("evidence permissions: %v %v", information, errorValue)
	}
}

func TestLLMFailureEvidenceRejectsInvalidIdentifiers(t *testing.T) {
	workspacePath := t.TempDir()
	for _, identifier := range []string{"", "../secret", strings.Repeat("a", 31), strings.Repeat("z", 32)} {
		if _, errorValue := llmbackend.ReadFailureEvidence(workspacePath, identifier); errorValue == nil {
			t.Fatalf("accepted invalid identifier %q", identifier)
		}
	}
}
