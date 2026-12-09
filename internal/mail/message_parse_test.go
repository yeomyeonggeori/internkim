package mail

import (
	"mime"
	"strings"
	"testing"
	"unicode/utf8"

	"github.com/emersion/go-imap/v2"
)

func TestMailMailboxResponsesFromListDataSkipsNonSelectableMailboxes(t *testing.T) {
	total := uint32(3)
	unseen := uint32(1)
	mailboxes := MailboxResponsesFromListData([]*imap.ListData{
		{Mailbox: "INBOX", Status: &imap.StatusData{NumMessages: &total, NumUnseen: &unseen}},
		{Mailbox: "Folders", Attrs: []imap.MailboxAttr{imap.MailboxAttrNoSelect}},
		{Mailbox: "[Gmail]", Attrs: []imap.MailboxAttr{`\HasChildren`, `\Noselect`}},
		{Mailbox: "[Gmail]/보낸편지함", Attrs: []imap.MailboxAttr{`\sent`}},
		{Mailbox: "[Gmail]/전체보관함", Attrs: []imap.MailboxAttr{imap.MailboxAttrAll}},
		{Mailbox: "[Gmail]/별표편지함", Attrs: []imap.MailboxAttr{imap.MailboxAttrFlagged}},
		{Mailbox: "[Gmail]/중요", Attrs: []imap.MailboxAttr{imap.MailboxAttrImportant}},
	})
	if len(mailboxes) != 5 {
		t.Fatalf("mailboxes = %#v", mailboxes)
	}
	if mailboxes[0].Name != "INBOX" || mailboxes[0].Total != 3 || mailboxes[0].Unseen != 1 {
		t.Fatalf("mailbox = %#v", mailboxes[0])
	}
	wantDisplay := []string{"INBOX", "Sent", "All Mail", "Starred", "Important"}
	for index, want := range wantDisplay {
		if mailboxes[index].DisplayName != want {
			t.Fatalf("mailboxes[%d].DisplayName = %q, want %q", index, mailboxes[index].DisplayName, want)
		}
	}
}

func TestMailMailboxResponsesFromListDataUsesZeroCountsWithoutStatus(t *testing.T) {
	mailboxes := MailboxResponsesFromListData([]*imap.ListData{{Mailbox: "Sent"}})
	if len(mailboxes) != 1 {
		t.Fatalf("mailboxes = %#v", mailboxes)
	}
	if mailboxes[0].Name != "Sent" || mailboxes[0].Total != 0 || mailboxes[0].Unseen != 0 {
		t.Fatalf("mailbox = %#v", mailboxes[0])
	}
}

func TestDecodeMailHeaderDecodesEncodedWords(t *testing.T) {
	encodedSubject := mime.QEncoding.Encode("utf-8", "테스트 제목")
	if subject := DecodeHeader(encodedSubject); subject != "테스트 제목" {
		t.Fatalf("subject = %q", subject)
	}
}

func TestIMAPAddressListStringDecodesDisplayNames(t *testing.T) {
	encodedName := mime.QEncoding.Encode("utf-8", "네이버")
	addresses := []imap.Address{{Name: encodedName, Mailbox: "account_noreply", Host: "navercorp.com"}}
	if value := IMAPAddressListString(addresses); value != "네이버 <account_noreply@navercorp.com>" {
		t.Fatalf("address = %q", value)
	}
}

func TestParseMailDocumentKeepsHTMLBody(t *testing.T) {
	document := strings.Join([]string{
		"Content-Type: multipart/alternative; boundary=frontier",
		"",
		"--frontier",
		"Content-Type: text/plain; charset=utf-8",
		"",
		"Plain body",
		"--frontier",
		"Content-Type: text/html; charset=utf-8",
		"",
		"<html><body><strong>HTML body</strong></body></html>",
		"--frontier--",
		"",
	}, "\r\n")
	parsedDocument := ParseDocument([]byte(document))
	if parsedDocument.PlainText != "Plain body" {
		t.Fatalf("plain text = %q", parsedDocument.PlainText)
	}
	if !strings.Contains(parsedDocument.HTML, "<strong>HTML body</strong>") {
		t.Fatalf("html = %q", parsedDocument.HTML)
	}
}

func TestParseMailDocumentFallsBackToHTMLText(t *testing.T) {
	document := strings.Join([]string{
		"Content-Type: text/html; charset=utf-8",
		"",
		"<html><body><strong>HTML only</strong></body></html>",
	}, "\r\n")
	parsedDocument := ParseDocument([]byte(document))
	if parsedDocument.PlainText != "HTML only" {
		t.Fatalf("plain text = %q", parsedDocument.PlainText)
	}
	if !strings.Contains(parsedDocument.HTML, "<strong>HTML only</strong>") {
		t.Fatalf("html = %q", parsedDocument.HTML)
	}
}

func TestMailPreviewTruncatesByRune(t *testing.T) {
	preview := Preview(strings.Repeat("가", 221))
	if !utf8.ValidString(preview) {
		t.Fatalf("preview is invalid UTF-8: %q", preview)
	}
	if len([]rune(preview)) != 220 {
		t.Fatalf("preview rune length = %d", len([]rune(preview)))
	}
}
