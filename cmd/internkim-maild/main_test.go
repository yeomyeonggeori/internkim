package main

import (
	"encoding/json"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/mail"
	"github.com/yeomyeonggeori/internkim/internal/mail/mailtest"
)

var sampleMailUser = mailtest.User{Username: "member1@example.com", Password: "imap-secret"}

func sampleAccountOn(server *mailtest.Server) mail.Account {
	host, port, _ := net.SplitHostPort(server.Address)
	portNumber, _ := strconv.Atoi(port)
	return mail.Account{
		Email:        sampleMailUser.Username,
		IMAPHost:     host,
		IMAPPort:     portNumber,
		IMAPSecurity: "none",
		IMAPUsername: sampleMailUser.Username,
		IMAPPassword: sampleMailUser.Password,
		SMTPHost:     host,
		SMTPUsername: sampleMailUser.Username,
		SMTPPassword: "smtp-secret",
	}
}

const sampleServiceToken = "token-of-the-host-services"

func serviceTokenFile(t *testing.T) string {
	t.Helper()
	tokenPath := filepath.Join(t.TempDir(), "service-token")
	if errorValue := os.WriteFile(tokenPath, []byte(sampleServiceToken+"\n"), 0o440); errorValue != nil {
		t.Fatal(errorValue)
	}
	return tokenPath
}

func mailRequest(t *testing.T, operation string, body map[string]any) *http.Request {
	t.Helper()
	payload, errorValue := json.Marshal(body)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	return httptest.NewRequest(http.MethodPost, "/v1/mail/"+operation, strings.NewReader(string(payload)))
}

func askMaild(t *testing.T, handler http.Handler, operation string, body map[string]any) {
	t.Helper()
	request := mailRequest(t, operation, body)
	request.Header.Set("Authorization", "Bearer "+sampleServiceToken)
	recorder := httptest.NewRecorder()
	handler.ServeHTTP(recorder, request)
	if recorder.Code != http.StatusOK {
		t.Fatalf("%s answered %d: %s", operation, recorder.Code, recorder.Body.String())
	}
}

func TestMaildSignsInOnceForEveryRefetchOfTheMailboxesAndTheFirstPage(t *testing.T) {
	imapServer := mailtest.Start(t, sampleMailUser)
	imapServer.Deliver(t, sampleMailUser.Username, "INBOX", 3)
	backend := mail.NewPooledBackend(nil)
	defer backend.Close()
	handler := newMailServer("127.0.0.1:0", backend, t.TempDir(), serviceTokenFile(t)).Handler
	account := sampleAccountOn(imapServer)

	for range 3 {
		askMaild(t, handler, "mailboxes", map[string]any{"account": account})
		askMaild(t, handler, "messages", map[string]any{"account": account, "list": map[string]any{"mailbox": "INBOX", "limit": 50}})
	}

	if connections := imapServer.Connections(); connections != 1 {
		t.Fatalf("three refetches signed in %d times", connections)
	}
}

func TestMaildSendsNoMailForACallerWithoutTheServiceToken(t *testing.T) {
	imapServer := mailtest.Start(t, sampleMailUser)
	backend := mail.NewPooledBackend(nil)
	defer backend.Close()
	handler := newMailServer("127.0.0.1:0", backend, t.TempDir(), serviceTokenFile(t)).Handler
	account := sampleAccountOn(imapServer)

	for _, operation := range []string{"send", "mailboxes"} {
		recorder := httptest.NewRecorder()
		handler.ServeHTTP(recorder, mailRequest(t, operation, map[string]any{"account": account}))
		if recorder.Code != http.StatusUnauthorized {
			t.Fatalf("%s without the service token answered %d, want 401", operation, recorder.Code)
		}
	}
	if connections := imapServer.Connections(); connections != 0 {
		t.Fatalf("a caller without the token reached the mail server %d times", connections)
	}
}
