package admind

import (
	"net/http"
	"testing"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/mail"
)

func TestConsecutiveRangesOfOnePartReadItFromIMAPOnce(t *testing.T) {
	service := newMailTestService(t)
	backend := &fakeMailBackend{attachment: mail.AttachmentPart{ContentType: "application/pdf", Bytes: []byte("%PDF-1.4 quarterly")}}
	service.mailBackend = backend
	saveConfiguredMailTestAccount(t, service)

	var received string
	for _, byteRange := range []string{"bytes=0-5", "bytes=6-11", "bytes=12-17"} {
		recorder := performMailAttachmentFileRequest(t, service, "/mail/api/messages/INBOX/42/attachment/file?part=2", byteRange)
		if recorder.Code != http.StatusPartialContent {
			t.Fatalf("%s: status=%d body=%s", byteRange, recorder.Code, recorder.Body.String())
		}
		received += recorder.Body.String()
	}

	if backend.partReads != 1 || received != "%PDF-1.4 quarterly" {
		t.Fatalf("part reads = %d, received = %q", backend.partReads, received)
	}
}

func TestAnotherPartIsReadFromIMAPOfItsOwn(t *testing.T) {
	service := newMailTestService(t)
	backend := &fakeMailBackend{attachment: mail.AttachmentPart{Bytes: []byte("content")}}
	service.mailBackend = backend
	saveConfiguredMailTestAccount(t, service)

	performMailAttachmentFileRequest(t, service, "/mail/api/messages/INBOX/42/attachment/file?part=2", "bytes=0-1")
	performMailAttachmentFileRequest(t, service, "/mail/api/messages/INBOX/42/attachment/file?part=3", "bytes=0-1")
	performMailAttachmentFileRequest(t, service, "/mail/api/messages/INBOX/43/attachment/file?part=2", "bytes=0-1")

	if backend.partReads != 3 {
		t.Fatalf("part reads = %d, want one per part", backend.partReads)
	}
}

func TestARefusedPartIsAskedOfIMAPAgain(t *testing.T) {
	service := newMailTestService(t)
	backend := &fakeMailBackend{readRefusal: mail.Refusal{Status: http.StatusRequestEntityTooLarge, Reason: "part 2 is too large"}}
	service.mailBackend = backend
	saveConfiguredMailTestAccount(t, service)

	performMailAttachmentFileRequest(t, service, "/mail/api/messages/INBOX/42/attachment/file?part=2", "bytes=0-1")
	performMailAttachmentFileRequest(t, service, "/mail/api/messages/INBOX/42/attachment/file?part=2", "bytes=0-1")

	if backend.partReads != 2 {
		t.Fatalf("part reads = %d, want a refusal never held", backend.partReads)
	}
}

func TestAHeldPartIsLetGoAfterSittingIdle(t *testing.T) {
	var cache mailPartCache
	key := mailPartKey{actorEmail: "admin@example.com", mailbox: "INBOX", uid: 42, partID: "2"}
	start := time.Now()
	cache.keep(key, mail.AttachmentPart{Bytes: []byte("content")}, start)

	if _, isHeld := cache.read(key, start.Add(mailPartIdleLifetime/2)); !isHeld {
		t.Fatal("a part read within its idle lifetime was let go")
	}
	if _, isHeld := cache.read(key, start.Add(mailPartIdleLifetime)); !isHeld {
		t.Fatal("reading a part did not extend its lifetime")
	}
	if _, isHeld := cache.read(key, start.Add(3*mailPartIdleLifetime)); isHeld {
		t.Fatal("an idle part was still held")
	}
}

func TestOnlyTheLatestPartsAreHeld(t *testing.T) {
	var cache mailPartCache
	now := time.Now()
	keys := []mailPartKey{}
	for partID := range mailPartCapacity + 1 {
		key := mailPartKey{actorEmail: "admin@example.com", mailbox: "INBOX", uid: 42, partID: string(rune('2' + partID))}
		keys = append(keys, key)
		cache.keep(key, mail.AttachmentPart{Bytes: []byte("content")}, now)
	}

	if _, isHeld := cache.read(keys[0], now); isHeld {
		t.Fatal("the oldest part outlived the capacity")
	}
	if _, isHeld := cache.read(keys[len(keys)-1], now); !isHeld {
		t.Fatal("the newest part was not held")
	}
	if len(cache.held) != mailPartCapacity {
		t.Fatalf("held %d parts, capacity %d", len(cache.held), mailPartCapacity)
	}
}
