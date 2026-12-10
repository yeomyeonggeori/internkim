package admind

import (
	"context"
	"encoding/json"
	"net/http"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/mail"
)

func TestCachedMailMessagesRequireMatchingCursor(t *testing.T) {
	service := newMailTestService(t)
	saveConfiguredMailTestAccount(t, service)
	if errorValue := service.saveCachedMailMessages(context.Background(), "admin@example.com", mail.MessageListRequest{
		Mailbox: "INBOX",
		Limit:   15,
	}, mail.MessageListResponse{Messages: []mail.MessageResponse{{UID: 42, Mailbox: "INBOX", Subject: "First page"}}}); errorValue != nil {
		t.Fatal(errorValue)
	}

	_, found, errorValue := service.readCachedMailMessages(context.Background(), "admin@example.com", mail.MessageListRequest{
		Mailbox:   "INBOX",
		Limit:     15,
		BeforeUID: 42,
	})
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	if found {
		t.Fatal("cursor page used first page cache marker")
	}
}

func TestCachedMailMessagesRequireMatchingLimit(t *testing.T) {
	service := newMailTestService(t)
	saveConfiguredMailTestAccount(t, service)
	if errorValue := service.saveCachedMailMessages(context.Background(), "admin@example.com", mail.MessageListRequest{
		Mailbox: "INBOX",
		Limit:   15,
	}, mail.MessageListResponse{Messages: []mail.MessageResponse{{UID: 42, Mailbox: "INBOX", Subject: "First page"}}}); errorValue != nil {
		t.Fatal(errorValue)
	}

	_, found, errorValue := service.readCachedMailMessages(context.Background(), "admin@example.com", mail.MessageListRequest{
		Mailbox: "INBOX",
		Limit:   10,
	})
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	if found {
		t.Fatal("cached page ignored requested limit")
	}
}

func TestCachedMailMessagesKeepSavedNextCursor(t *testing.T) {
	service := newMailTestService(t)
	saveConfiguredMailTestAccount(t, service)
	nextCursor := mail.EncodeMessageCursor(mail.MessageListRequest{Mailbox: "INBOX"}, 12)
	if errorValue := service.saveCachedMailMessages(context.Background(), "admin@example.com", mail.MessageListRequest{
		Mailbox: "INBOX",
		Limit:   15,
	}, mail.MessageListResponse{
		Messages:   []mail.MessageResponse{{UID: 42, Mailbox: "INBOX", Subject: "First page"}},
		NextCursor: nextCursor,
	}); errorValue != nil {
		t.Fatal(errorValue)
	}

	result, found, errorValue := service.readCachedMailMessages(context.Background(), "admin@example.com", mail.MessageListRequest{
		Mailbox: "INBOX",
		Limit:   15,
	})
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	if !found {
		t.Fatal("cached page not found")
	}
	if result.NextCursor != nextCursor {
		t.Fatalf("next cursor = %q want %q", result.NextCursor, nextCursor)
	}
}

func TestCachedMailMessagesReplacePageSnapshot(t *testing.T) {
	service := newMailTestService(t)
	saveConfiguredMailTestAccount(t, service)
	input := mail.MessageListRequest{
		Mailbox: "INBOX",
		Limit:   15,
	}
	if errorValue := service.saveCachedMailMessages(context.Background(), "admin@example.com", input, mail.MessageListResponse{
		Messages: []mail.MessageResponse{
			{UID: 42, Mailbox: "INBOX", Subject: "Old newest"},
			{UID: 41, Mailbox: "INBOX", Subject: "Old older"},
		},
	}); errorValue != nil {
		t.Fatal(errorValue)
	}
	if errorValue := service.saveCachedMailMessages(context.Background(), "admin@example.com", input, mail.MessageListResponse{
		Messages: []mail.MessageResponse{{UID: 43, Mailbox: "INBOX", Subject: "Current newest"}},
	}); errorValue != nil {
		t.Fatal(errorValue)
	}

	result, found, errorValue := service.readCachedMailMessages(context.Background(), "admin@example.com", input)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	if !found {
		t.Fatal("cached page not found")
	}
	if len(result.Messages) != 1 || result.Messages[0].UID != 43 {
		t.Fatalf("messages = %#v", result.Messages)
	}
}

func TestMailMessageListIgnoresCacheWriteFailure(t *testing.T) {
	service := newMailTestService(t)
	backend := &fakeMailBackend{
		messages: []mail.MessageResponse{{UID: 42, Mailbox: "INBOX", Subject: "Remote"}},
	}
	service.mailBackend = backend
	saveConfiguredMailTestAccount(t, service)
	dropMailCacheTable(t, service, "mail_message_cache")

	response := performMailRequest(t, service, http.MethodGet, "/mail/api/messages?mailbox=INBOX", "")

	if response.Code != http.StatusOK {
		t.Fatalf("status = %d body = %s", response.Code, response.Body.String())
	}
	var result mail.MessageListResponse
	if errorValue := json.Unmarshal(response.Body.Bytes(), &result); errorValue != nil {
		t.Fatal(errorValue)
	}
	if len(result.Messages) != 1 || result.Messages[0].UID != 42 {
		t.Fatalf("messages = %#v", result.Messages)
	}
}

func TestMailMessageMoveIgnoresCacheDeleteFailure(t *testing.T) {
	service := newMailTestService(t)
	backend := &fakeMailBackend{}
	service.mailBackend = backend
	saveConfiguredMailTestAccount(t, service)
	dropMailCacheTable(t, service, "mail_message_cache")

	response := performMailRequest(t, service, http.MethodPost, "/mail/api/messages/INBOX/42/move", `{"targetMailbox":"Archive"}`)

	if response.Code != http.StatusOK {
		t.Fatalf("status = %d body = %s", response.Code, response.Body.String())
	}
	if backend.movedUID != 42 || backend.movedTarget != "Archive" {
		t.Fatalf("move uid = %d target = %q", backend.movedUID, backend.movedTarget)
	}
}

func TestMailMessageDetailReadServesCachedBodyWithoutHittingBackend(t *testing.T) {
	service := newMailTestService(t)
	backend := &fakeMailBackend{
		messageDetail: mail.MessageDetailResponse{
			UID:      42,
			Mailbox:  "INBOX",
			Subject:  "Cached body",
			From:     "sender@example.com",
			To:       "admin@example.com",
			Body:     "Plain body",
			BodyHTML: "<p>HTML body</p>",
			IsRead:   false,
		},
	}
	service.mailBackend = backend
	saveConfiguredMailTestAccount(t, service)

	first := performMailRequest(t, service, http.MethodGet, "/mail/api/messages/INBOX/42", "")
	if first.Code != http.StatusOK || backend.readCalls != 1 {
		t.Fatalf("first status=%d readCalls=%d body=%s", first.Code, backend.readCalls, first.Body.String())
	}

	markResponse := performMailRequest(t, service, http.MethodPost, "/mail/api/messages/INBOX/42/flags", `{"seen":true}`)
	if markResponse.Code != http.StatusOK {
		t.Fatalf("mark status=%d body=%s", markResponse.Code, markResponse.Body.String())
	}

	second := performMailRequest(t, service, http.MethodGet, "/mail/api/messages/INBOX/42", "")
	if second.Code != http.StatusOK || backend.readCalls != 1 {
		t.Fatalf("second status=%d readCalls=%d body=%s", second.Code, backend.readCalls, second.Body.String())
	}
	var detail mail.MessageDetailResponse
	if errorValue := json.Unmarshal(second.Body.Bytes(), &detail); errorValue != nil {
		t.Fatal(errorValue)
	}
	if detail.Body != "Plain body" || detail.BodyHTML != "<p>HTML body</p>" || !detail.IsRead {
		t.Fatalf("cached detail = %#v", detail)
	}
}

func TestMailMessageListUIDValidityChangeInvalidatesCachedDetail(t *testing.T) {
	service := newMailTestService(t)
	backend := &fakeMailBackend{
		uidValidity: 100,
		messages:    []mail.MessageResponse{{UID: 42, Mailbox: "INBOX", Subject: "Original"}},
		messageDetail: mail.MessageDetailResponse{
			UID:     42,
			Mailbox: "INBOX",
			Subject: "Original",
			Body:    "Old body",
		},
	}
	service.mailBackend = backend
	saveConfiguredMailTestAccount(t, service)

	if response := performMailRequest(t, service, http.MethodGet, "/mail/api/messages?mailbox=INBOX", ""); response.Code != http.StatusOK {
		t.Fatalf("initial list status=%d", response.Code)
	}
	if response := performMailRequest(t, service, http.MethodGet, "/mail/api/messages/INBOX/42", ""); response.Code != http.StatusOK {
		t.Fatalf("first read status=%d", response.Code)
	}
	if backend.readCalls != 1 {
		t.Fatalf("readCalls = %d want 1", backend.readCalls)
	}

	backend.uidValidity = 101
	backend.messageDetail.Body = "New body after UIDValidity bump"
	if response := performMailRequest(t, service, http.MethodGet, "/mail/api/messages?mailbox=INBOX", ""); response.Code != http.StatusOK {
		t.Fatalf("second list status=%d", response.Code)
	}
	secondRead := performMailRequest(t, service, http.MethodGet, "/mail/api/messages/INBOX/42", "")
	if secondRead.Code != http.StatusOK || backend.readCalls != 2 {
		t.Fatalf("second read status=%d readCalls=%d body=%s", secondRead.Code, backend.readCalls, secondRead.Body.String())
	}
	var detail mail.MessageDetailResponse
	if errorValue := json.Unmarshal(secondRead.Body.Bytes(), &detail); errorValue != nil {
		t.Fatal(errorValue)
	}
	if detail.Body != "New body after UIDValidity bump" {
		t.Fatalf("detail body = %q", detail.Body)
	}
}

func dropMailCacheTable(t *testing.T, service *Service, tableName string) {
	t.Helper()
	database, errorValue := service.openMailDatabase(context.Background())
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	defer database.Close()
	if _, errorValue := database.ExecContext(context.Background(), "DROP TABLE IF EXISTS "+tableName); errorValue != nil {
		t.Fatal(errorValue)
	}
}

func TestCachedUnreadMailListIsKeptApartFromTheWholeMailbox(t *testing.T) {
	service := newMailTestService(t)
	saveConfiguredMailTestAccount(t, service)
	wholeMailbox := mail.MessageListRequest{Mailbox: "INBOX", Limit: 15}
	unreadOnly := mail.MessageListRequest{Mailbox: "INBOX", Limit: 15, UnreadOnly: true}
	if errorValue := service.saveCachedMailMessages(context.Background(), "admin@example.com", wholeMailbox, mail.MessageListResponse{
		Messages: []mail.MessageResponse{{UID: 43, Mailbox: "INBOX", Subject: "Read newest", IsRead: true}},
	}); errorValue != nil {
		t.Fatal(errorValue)
	}
	if errorValue := service.saveCachedMailMessages(context.Background(), "admin@example.com", unreadOnly, mail.MessageListResponse{
		Messages: []mail.MessageResponse{{UID: 7, Mailbox: "INBOX", Subject: "Old unread"}},
	}); errorValue != nil {
		t.Fatal(errorValue)
	}

	wholeResult, _, errorValue := service.readCachedMailMessages(context.Background(), "admin@example.com", wholeMailbox)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	unreadResult, _, errorValue := service.readCachedMailMessages(context.Background(), "admin@example.com", unreadOnly)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	if len(wholeResult.Messages) != 1 || wholeResult.Messages[0].UID != 43 {
		t.Fatalf("whole mailbox = %#v", wholeResult.Messages)
	}
	if len(unreadResult.Messages) != 1 || unreadResult.Messages[0].UID != 7 {
		t.Fatalf("unread only = %#v", unreadResult.Messages)
	}
}
