package admind

import (
	"context"
	"database/sql"
	"encoding/json"
	"mime"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/mail"
)

var sampleAttachments = []mail.MessageAttachment{
	{PartID: "2", Filename: "report.pdf", ContentType: "application/pdf", Size: 1200},
	{PartID: "3", ContentType: "image/png", Size: 300, ContentID: "logo@example.com", IsInline: true},
}

func TestACachedMailMessageStillCarriesItsAttachments(t *testing.T) {
	service := newMailTestService(t)
	backend := &fakeMailBackend{messageDetail: mail.MessageDetailResponse{UID: 42, Mailbox: "INBOX", Subject: "Report", Attachments: sampleAttachments}}
	service.mailBackend = backend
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
	if !slices.Equal(detail.Attachments, sampleAttachments) {
		t.Fatalf("cached attachments = %+v, want %+v", detail.Attachments, sampleAttachments)
	}
}

func TestACachedMailListStillMarksAMessageCarryingAFile(t *testing.T) {
	service := newMailTestService(t)
	saveConfiguredMailTestAccount(t, service)
	input := mail.MessageListRequest{Mailbox: "INBOX", Limit: 15}
	if errorValue := service.saveCachedMailMessages(context.Background(), "admin@example.com", input, mail.MessageListResponse{
		Messages: []mail.MessageResponse{{UID: 42, Mailbox: "INBOX", HasAttachments: true}, {UID: 41, Mailbox: "INBOX"}},
	}); errorValue != nil {
		t.Fatal(errorValue)
	}

	result, found, errorValue := service.readCachedMailMessages(context.Background(), "admin@example.com", input)
	if errorValue != nil || !found {
		t.Fatalf("found = %v, error = %v", found, errorValue)
	}
	if len(result.Messages) != 2 || !result.Messages[0].HasAttachments || result.Messages[1].HasAttachments {
		t.Fatalf("messages = %+v", result.Messages)
	}
}

func TestMailDetailsCachedBeforeAttachmentsAreReadAgain(t *testing.T) {
	database, errorValue := sql.Open("sqlite", sqliteDatabaseDSN(filepath.Join(t.TempDir(), "mail.sqlite")))
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	defer database.Close()
	if _, errorValue := database.ExecContext(context.Background(), `
CREATE TABLE mail_message_cache (
	actor_email TEXT NOT NULL, mailbox TEXT NOT NULL, uid INTEGER NOT NULL, subject TEXT NOT NULL,
	from_address TEXT NOT NULL, to_addresses TEXT NOT NULL, cc_addresses TEXT NOT NULL, date TEXT NOT NULL,
	preview TEXT NOT NULL, body TEXT NOT NULL, body_html TEXT NOT NULL, is_read INTEGER NOT NULL,
	detail_cached INTEGER NOT NULL DEFAULT 0, dmarc_passed_domain TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL,
	PRIMARY KEY(actor_email, mailbox, uid));
INSERT INTO mail_message_cache VALUES ('admin@example.com', 'INBOX', 42, 'Report', 'sender@example.com', '', '', '', '', 'Body', '', 0, 1, '', '2026-01-01T00:00:00Z');`); errorValue != nil {
		t.Fatal(errorValue)
	}

	if errorValue := ensureMailSchema(context.Background(), database); errorValue != nil {
		t.Fatal(errorValue)
	}

	var detailCached int
	var attachments string
	if errorValue := database.QueryRowContext(context.Background(), `SELECT detail_cached, attachments FROM mail_message_cache WHERE uid = 42`).Scan(&detailCached, &attachments); errorValue != nil {
		t.Fatal(errorValue)
	}
	if detailCached != 0 || attachments != "[]" {
		t.Fatalf("detail_cached = %d, attachments = %q; the detail should be read again", detailCached, attachments)
	}
}

func TestMailAttachmentRouteReadsThePartItNames(t *testing.T) {
	service := newMailTestService(t)
	backend := &fakeMailBackend{attachment: mail.AttachmentPart{Filename: "report.pdf", ContentType: "application/pdf", Bytes: []byte("%PDF-1.4\n")}}
	service.mailBackend = backend
	saveConfiguredMailTestAccount(t, service)

	recorder := performMailRequest(t, service, http.MethodGet, "/mail/api/messages/Work%2FReports/42/attachment?part=1.2", "")

	if recorder.Code != http.StatusOK || backend.attachmentAsk != "Work/Reports/1.2" {
		t.Fatalf("status=%d asked=%q body=%s", recorder.Code, backend.attachmentAsk, recorder.Body.String())
	}
	var content mail.AttachmentContent
	if errorValue := json.Unmarshal(recorder.Body.Bytes(), &content); errorValue != nil {
		t.Fatal(errorValue)
	}
	want := mail.AttachmentContent{Filename: "report.pdf", ContentType: "application/pdf", Size: 9, ContentBase64: "JVBERi0xLjQK"}
	if content != want {
		t.Fatalf("content = %+v, want %+v", content, want)
	}
}

func performMailAttachmentFileRequest(t *testing.T, service *Service, path string, rangeHeader string) *httptest.ResponseRecorder {
	t.Helper()
	request := httptest.NewRequest(http.MethodGet, path, nil)
	request.RemoteAddr = "127.0.0.1:12345"
	request.Header.Set("CF-Access-Authenticated-User-Email", "admin@example.com")
	if rangeHeader != "" {
		request.Header.Set("Range", rangeHeader)
	}
	response := httptest.NewRecorder()
	service.handleMail(response, request)
	return response
}

func TestMailAttachmentFileRouteAnswersTheRangeAskedOfThePartItNames(t *testing.T) {
	service := newMailTestService(t)
	backend := &fakeMailBackend{attachment: mail.AttachmentPart{Filename: "분기 보고.pdf", ContentType: "application/pdf", Bytes: []byte("%PDF-1.4 quarterly")}}
	service.mailBackend = backend
	saveConfiguredMailTestAccount(t, service)

	recorder := performMailAttachmentFileRequest(t, service, "/mail/api/messages/Work%2FReports/42/attachment/file?part=1.2", "bytes=5-7")

	if recorder.Code != http.StatusPartialContent || backend.attachmentAsk != "Work/Reports/1.2" {
		t.Fatalf("status=%d asked=%q body=%s", recorder.Code, backend.attachmentAsk, recorder.Body.String())
	}
	if recorder.Body.String() != "1.4" || recorder.Header().Get("Content-Range") != "bytes 5-7/18" {
		t.Fatalf("body=%q content-range=%q", recorder.Body.String(), recorder.Header().Get("Content-Range"))
	}
	if recorder.Header().Get("Content-Type") != "application/pdf" {
		t.Fatalf("content-type = %q", recorder.Header().Get("Content-Type"))
	}
	_, parameters, errorValue := mime.ParseMediaType(recorder.Header().Get("Content-Disposition"))
	if errorValue != nil || parameters["filename"] != "분기 보고.pdf" {
		t.Fatalf("content-disposition = %q (%v)", recorder.Header().Get("Content-Disposition"), errorValue)
	}
}

func TestMailAttachmentFileRouteAnswersTheWholePartWhenNoRangeIsAsked(t *testing.T) {
	service := newMailTestService(t)
	service.mailBackend = &fakeMailBackend{attachment: mail.AttachmentPart{ContentType: "application/octet-stream", Bytes: []byte("unnamed")}}
	saveConfiguredMailTestAccount(t, service)

	recorder := performMailAttachmentFileRequest(t, service, "/mail/api/messages/INBOX/42/attachment/file?part=2", "")

	if recorder.Code != http.StatusOK || recorder.Body.String() != "unnamed" || recorder.Header().Get("Content-Disposition") != "attachment" {
		t.Fatalf("status=%d body=%q disposition=%q", recorder.Code, recorder.Body.String(), recorder.Header().Get("Content-Disposition"))
	}
}

func TestBothAttachmentRoutesRefuseAsThePartReaderRefuses(t *testing.T) {
	for _, path := range []string{"/mail/api/messages/INBOX/42/attachment?part=2", "/mail/api/messages/INBOX/42/attachment/file?part=2"} {
		service := newMailTestService(t)
		service.mailBackend = &fakeMailBackend{readRefusal: mail.Refusal{Status: http.StatusRequestEntityTooLarge, Reason: "part 2 is too large"}}
		saveConfiguredMailTestAccount(t, service)

		recorder := performMailAttachmentFileRequest(t, service, path, "")

		if recorder.Code != http.StatusRequestEntityTooLarge || !strings.Contains(recorder.Body.String(), "part 2 is too large") {
			t.Fatalf("%s: status=%d body=%s", path, recorder.Code, recorder.Body.String())
		}
	}
}

func TestMailAttachmentFileRouteRefusesARequesterWithoutAMailAccount(t *testing.T) {
	service := newMailTestService(t)
	backend := &fakeMailBackend{attachment: mail.AttachmentPart{Bytes: []byte("never read")}}
	service.mailBackend = backend

	recorder := performMailAttachmentFileRequest(t, service, "/mail/api/messages/INBOX/42/attachment/file?part=2", "bytes=0-3")

	if recorder.Code != http.StatusBadRequest || backend.attachmentAsk != "" {
		t.Fatalf("status=%d asked=%q body=%s", recorder.Code, backend.attachmentAsk, recorder.Body.String())
	}
}
