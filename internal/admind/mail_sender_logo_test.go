package admind

import (
	"context"
	"database/sql"
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/mail"
)

const sampleSenderLogoSVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"/>`

type publishedBIMIRecords map[string][]string

func (records publishedBIMIRecords) LookupTXT(_ context.Context, name string) ([]string, error) {
	return records[name], nil
}

type servedLogos map[string]string

func (logos servedLogos) FetchLogo(_ context.Context, logoURL string) ([]byte, error) {
	return []byte(logos[logoURL]), nil
}

func TestACachedMailMessageStillCarriesItsSendersLogo(t *testing.T) {
	service := newMailTestService(t)
	backend := &fakeMailBackend{messageDetail: mail.MessageDetailResponse{
		UID:               42,
		Mailbox:           "INBOX",
		Subject:           "Newsletter",
		From:              "news@example.com",
		DMARCPassedDomain: "example.com",
	}}
	service.mailBackend = backend
	service.senderLogos = mail.NewSenderLogos(
		publishedBIMIRecords{"default._bimi.example.com": {"v=BIMI1; l=https://example.com/logo.svg"}},
		servedLogos{"https://example.com/logo.svg": sampleSenderLogoSVG},
		time.Now,
	)
	saveConfiguredMailTestAccount(t, service)

	performMailRequest(t, service, http.MethodGet, "/mail/api/messages/INBOX/42", "")
	cached := performMailRequest(t, service, http.MethodGet, "/mail/api/messages/INBOX/42", "")
	if cached.Code != http.StatusOK || backend.readCalls != 1 {
		t.Fatalf("cached read status=%d readCalls=%d body=%s", cached.Code, backend.readCalls, cached.Body.String())
	}
	var detail mail.MessageDetailResponse
	if errorValue := json.Unmarshal(cached.Body.Bytes(), &detail); errorValue != nil {
		t.Fatal(errorValue)
	}
	if detail.SenderLogoURL != "https://example.com/logo.svg" {
		t.Fatalf("cached detail sender logo URL = %q", detail.SenderLogoURL)
	}
}

func TestMailDetailsCachedBeforeTheDMARCDomainAreReadAgain(t *testing.T) {
	databasePath := filepath.Join(t.TempDir(), "mail.sqlite")
	if errorValue := os.MkdirAll(filepath.Dir(databasePath), 0o700); errorValue != nil {
		t.Fatal(errorValue)
	}
	database, errorValue := sql.Open("sqlite", sqliteDatabaseDSN(databasePath))
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	defer database.Close()
	if _, errorValue := database.ExecContext(context.Background(), `
CREATE TABLE mail_message_cache (
	actor_email TEXT NOT NULL, mailbox TEXT NOT NULL, uid INTEGER NOT NULL, subject TEXT NOT NULL,
	from_address TEXT NOT NULL, to_addresses TEXT NOT NULL, cc_addresses TEXT NOT NULL, date TEXT NOT NULL,
	preview TEXT NOT NULL, body TEXT NOT NULL, body_html TEXT NOT NULL, is_read INTEGER NOT NULL,
	detail_cached INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL,
	PRIMARY KEY(actor_email, mailbox, uid));
INSERT INTO mail_message_cache VALUES ('admin@example.com', 'INBOX', 42, 'Newsletter', 'news@example.com', '', '', '', '', 'Body', '', 0, 1, '2026-01-01T00:00:00Z');`); errorValue != nil {
		t.Fatal(errorValue)
	}

	if errorValue := ensureMailSchema(context.Background(), database); errorValue != nil {
		t.Fatal(errorValue)
	}

	var detailCached int
	var dmarcPassedDomain string
	if errorValue := database.QueryRowContext(context.Background(), `SELECT detail_cached, dmarc_passed_domain FROM mail_message_cache WHERE uid = 42`).Scan(&detailCached, &dmarcPassedDomain); errorValue != nil {
		t.Fatal(errorValue)
	}
	if detailCached != 0 || dmarcPassedDomain != "" {
		t.Fatalf("detail_cached = %d, dmarc_passed_domain = %q; the detail should be read again", detailCached, dmarcPassedDomain)
	}
}
