package admind

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/mail"
)

func TestMailMessagesReturnNextCursor(t *testing.T) {
	service := newMailTestService(t)
	backend := &fakeMailBackend{
		messages: []mail.MessageResponse{
			{UID: 12, Mailbox: "INBOX", Subject: "Newest"},
			{UID: 11, Mailbox: "INBOX", Subject: "Older"},
			{UID: 10, Mailbox: "INBOX", Subject: "Oldest"},
		},
	}
	service.mailBackend = backend
	saveConfiguredMailTestAccount(t, service)

	response := performMailRequest(t, service, http.MethodGet, "/mail/api/messages?mailbox=INBOX&limit=2", "")
	if response.Code != http.StatusOK {
		t.Fatalf("status = %d body = %s", response.Code, response.Body.String())
	}
	var result mail.MessageListResponse
	if errorValue := json.Unmarshal(response.Body.Bytes(), &result); errorValue != nil {
		t.Fatal(errorValue)
	}
	if len(result.Messages) != 2 || result.NextCursor == "" {
		t.Fatalf("result = %#v", result)
	}
	cursor, errorValue := mail.DecodeMessageCursor(result.NextCursor)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	if cursor.Mailbox != "INBOX" || cursor.BeforeUID != 11 {
		t.Fatalf("cursor = %#v", cursor)
	}
}

func TestMailMessagesApplyCursorToRequest(t *testing.T) {
	service := newMailTestService(t)
	backend := &fakeMailBackend{}
	service.mailBackend = backend
	saveConfiguredMailTestAccount(t, service)
	cursor := mail.EncodeMessageCursor(mail.MessageListRequest{Mailbox: "INBOX", Query: "invoice"}, 20)

	response := performMailRequest(t, service, http.MethodGet, "/mail/api/messages?mailbox=INBOX&query=invoice&limit=5&cursor="+cursor, "")
	if response.Code != http.StatusOK {
		t.Fatalf("status = %d body = %s", response.Code, response.Body.String())
	}
	if backend.listInput.BeforeUID != 20 || backend.listInput.Query != "invoice" || backend.listInput.Limit != 5 {
		t.Fatalf("list input = %#v", backend.listInput)
	}
}

func TestMailMessagesRejectInvalidCursor(t *testing.T) {
	service := newMailTestService(t)
	service.mailBackend = &fakeMailBackend{}
	saveConfiguredMailTestAccount(t, service)

	response := performMailRequest(t, service, http.MethodGet, "/mail/api/messages?mailbox=INBOX&cursor=not-a-cursor", "")
	if response.Code != http.StatusBadRequest || !strings.Contains(response.Body.String(), "invalid cursor") {
		t.Fatalf("status = %d body = %s", response.Code, response.Body.String())
	}
}

func TestMailMessagesRejectMismatchedCursor(t *testing.T) {
	service := newMailTestService(t)
	service.mailBackend = &fakeMailBackend{}
	saveConfiguredMailTestAccount(t, service)
	cursor := mail.EncodeMessageCursor(mail.MessageListRequest{Mailbox: "Sent"}, 20)

	response := performMailRequest(t, service, http.MethodGet, "/mail/api/messages?mailbox=INBOX&cursor="+cursor, "")
	if response.Code != http.StatusBadRequest || !strings.Contains(response.Body.String(), "invalid cursor") {
		t.Fatalf("status = %d body = %s", response.Code, response.Body.String())
	}
}

func TestMailMessagesPassUnreadOnlyToTheBackend(t *testing.T) {
	service := newMailTestService(t)
	backend := &fakeMailBackend{}
	service.mailBackend = backend
	saveConfiguredMailTestAccount(t, service)
	cursor := mail.EncodeMessageCursor(mail.MessageListRequest{Mailbox: "INBOX", UnreadOnly: true}, 20)

	response := performMailRequest(t, service, http.MethodGet, "/mail/api/messages?mailbox=INBOX&unreadOnly=true&limit=5&cursor="+cursor, "")
	if response.Code != http.StatusOK {
		t.Fatalf("status = %d body = %s", response.Code, response.Body.String())
	}
	if !backend.listInput.UnreadOnly || backend.listInput.BeforeUID != 20 {
		t.Fatalf("list input = %#v", backend.listInput)
	}
}

func TestMailMessagesRejectCursorFromTheOtherReadFilter(t *testing.T) {
	service := newMailTestService(t)
	service.mailBackend = &fakeMailBackend{}
	saveConfiguredMailTestAccount(t, service)
	wholeMailboxCursor := mail.EncodeMessageCursor(mail.MessageListRequest{Mailbox: "INBOX"}, 20)

	response := performMailRequest(t, service, http.MethodGet, "/mail/api/messages?mailbox=INBOX&unreadOnly=true&cursor="+wholeMailboxCursor, "")
	if response.Code != http.StatusBadRequest || !strings.Contains(response.Body.String(), "invalid cursor") {
		t.Fatalf("status = %d body = %s", response.Code, response.Body.String())
	}
}

func TestMailMessagesRejectUnreadOnlyThatIsNotABoolean(t *testing.T) {
	service := newMailTestService(t)
	service.mailBackend = &fakeMailBackend{}
	saveConfiguredMailTestAccount(t, service)

	response := performMailRequest(t, service, http.MethodGet, "/mail/api/messages?mailbox=INBOX&unreadOnly=maybe", "")
	if response.Code != http.StatusBadRequest || !strings.Contains(response.Body.String(), "unreadOnly must be true or false") {
		t.Fatalf("status = %d body = %s", response.Code, response.Body.String())
	}
}
