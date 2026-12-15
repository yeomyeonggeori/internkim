package admind

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/mail"
)

type fileReadAsTheSender struct {
	Requester    string `json:"requester"`
	Path         string `json:"path"`
	LargestBytes int64  `json:"largestBytes"`
}

func aRelayReadingFilesAsTheSender(t *testing.T, read *[]fileReadAsTheSender) string {
	t.Helper()
	server := httptest.NewServer(http.HandlerFunc(func(responseWriter http.ResponseWriter, request *http.Request) {
		var named fileReadAsTheSender
		if request.URL.Path != relayFileReadPath || json.NewDecoder(request.Body).Decode(&named) != nil {
			t.Fatalf("the relay was asked %s", request.URL.Path)
		}
		*read = append(*read, named)
		if strings.Contains(named.Path, "colleague") {
			http.Error(responseWriter, `{"error":"the store keeps nothing there this sender may read"}`, http.StatusNotFound)
			return
		}
		responseWriter.Header().Set("Content-Type", "application/pdf")
		responseWriter.Header().Set(relayFilenameHeader, url.PathEscape("분기 보고서.pdf"))
		_, _ = responseWriter.Write([]byte("%PDF-1.7"))
	}))
	t.Cleanup(server.Close)
	return server.URL
}

func TestMailSendAttachesWhatTheCompanyComputerReadAsTheSender(t *testing.T) {
	var read []fileReadAsTheSender
	service := newMailTestService(t)
	service.Configuration.RelayBaseURL = aRelayReadingFilesAsTheSender(t, &read)
	backend := &fakeMailBackend{}
	service.mailBackend = backend
	saveConfiguredMailTestAccount(t, service)

	response := performMailRequest(t, service, http.MethodPost, "/mail/api/messages/send", `{"to":["recipient@example.com"],"text":"Attached","attachments":["company-1/person/member-1/upload/file-1"]}`)

	if response.Code != http.StatusOK {
		t.Fatalf("status = %d body = %s", response.Code, response.Body.String())
	}
	if len(read) != 1 || read[0] != (fileReadAsTheSender{Requester: "admin@example.com", Path: "company-1/person/member-1/upload/file-1", LargestBytes: mail.LargestAttachmentBytes}) {
		t.Fatalf("the file is read as the person sending it, read %+v", read)
	}
	files := backend.sentMessage.Files
	if len(files) != 1 || files[0].Filename != "분기 보고서.pdf" || string(files[0].Content) != "%PDF-1.7" || files[0].ContentType != "application/pdf" {
		t.Fatalf("attached %+v", files)
	}
}

func TestMailSendRefusesAFileTheSenderMayNotReadWithTheRefusalsStatus(t *testing.T) {
	var read []fileReadAsTheSender
	service := newMailTestService(t)
	service.Configuration.RelayBaseURL = aRelayReadingFilesAsTheSender(t, &read)
	backend := &fakeMailBackend{}
	service.mailBackend = backend
	saveConfiguredMailTestAccount(t, service)

	response := performMailRequest(t, service, http.MethodPost, "/mail/api/messages/send", `{"to":["recipient@example.com"],"text":"Attached","attachments":["company-1/person/colleague/upload/file-2"]}`)

	if response.Code != http.StatusNotFound || !strings.Contains(response.Body.String(), "file-2") {
		t.Fatalf("status = %d body = %s", response.Code, response.Body.String())
	}
	if len(backend.sentMessage.To) != 0 {
		t.Fatalf("nothing is sent when a file is refused, sent %+v", backend.sentMessage)
	}
}

func TestAttachmentsPastTheLimitAreRefusedWhileTheyAreRead(t *testing.T) {
	service := newMailTestService(t)
	server := httptest.NewServer(http.HandlerFunc(func(responseWriter http.ResponseWriter, _ *http.Request) {
		responseWriter.Header().Set(relayFilenameHeader, "big.bin")
		_, _ = responseWriter.Write(make([]byte, mail.LargestAttachmentBytes+1))
	}))
	t.Cleanup(server.Close)
	service.Configuration.RelayBaseURL = server.URL

	_, errorValue := service.filesToAttach(t.Context(), "admin@example.com", []string{"/workspace/private/people/p1/big.bin"})

	if status, isRefusal := mail.RefusalStatus(errorValue); !isRefusal || status != http.StatusRequestEntityTooLarge {
		t.Fatalf("error = %v", errorValue)
	}
}
