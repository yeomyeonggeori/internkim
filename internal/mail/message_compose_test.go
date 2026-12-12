package mail

import (
	"bytes"
	"encoding/base64"
	"io"
	"net/http"
	"strings"
	"testing"

	"github.com/emersion/go-message"
)

var composingAccount = Account{FromAddress: "sender@example.com", DisplayName: "이샘플"}

type leafPart struct {
	header message.Header
	body   string
}

func composed(t *testing.T, input MessageSendRequest) []byte {
	t.Helper()
	composedMessage, errorValue := createMessageDocument(composingAccount, input)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	return composedMessage.document
}

func entityOf(t *testing.T, document []byte) *message.Entity {
	t.Helper()
	entity, errorValue := message.Read(bytes.NewReader(document))
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	return entity
}

func shapeOf(t *testing.T, document []byte) string {
	t.Helper()
	return shapeOfEntity(t, entityOf(t, document))
}

func shapeOfEntity(t *testing.T, entity *message.Entity) string {
	t.Helper()
	mediaType, _, _ := entity.Header.ContentType()
	reader := entity.MultipartReader()
	if reader == nil {
		return mediaType
	}
	children := []string{}
	for {
		part, errorValue := reader.NextPart()
		if errorValue == io.EOF {
			return mediaType + "[" + strings.Join(children, ",") + "]"
		}
		if errorValue != nil {
			t.Fatal(errorValue)
		}
		children = append(children, shapeOfEntity(t, part))
	}
}

func leavesOf(t *testing.T, document []byte) []leafPart {
	t.Helper()
	leaves := []leafPart{}
	if errorValue := entityOf(t, document).Walk(func(_ []int, part *message.Entity, _ error) error {
		if part.MultipartReader() != nil {
			return nil
		}
		content, errorValue := io.ReadAll(part.Body)
		leaves = append(leaves, leafPart{header: part.Header, body: string(content)})
		return errorValue
	}); errorValue != nil {
		t.Fatal(errorValue)
	}
	return leaves
}

func TestTextAloneIsOnePlainPart(t *testing.T) {
	document := composed(t, MessageSendRequest{To: []string{"to@example.com"}, Subject: "Hello", Text: "안녕하세요"})
	if shape := shapeOf(t, document); shape != "text/plain" {
		t.Fatalf("shape = %s", shape)
	}
	leaf := leavesOf(t, document)[0]
	_, parameters, _ := leaf.header.ContentType()
	if parameters["charset"] != "utf-8" || leaf.body != "안녕하세요" {
		t.Fatalf("charset = %q, body = %q", parameters["charset"], leaf.body)
	}
}

func TestHTMLAloneGainsAPlainTextAlternative(t *testing.T) {
	html := "<html><head><style>p{}</style></head><body><p>Hello <b>there</b></p><p>See <a href=\"https://example.com/a\">this</a></p></body></html>"
	document := composed(t, MessageSendRequest{To: []string{"to@example.com"}, Subject: "Hello", HTML: html})
	if shape := shapeOf(t, document); shape != "multipart/alternative[text/plain,text/html]" {
		t.Fatalf("shape = %s", shape)
	}
	leaves := leavesOf(t, document)
	if strings.ReplaceAll(leaves[0].body, "\r\n", "\n") != "Hello there\n\nSee this (https://example.com/a)" {
		t.Fatalf("plain text = %q", leaves[0].body)
	}
	if leaves[1].body != html {
		t.Fatalf("html = %q", leaves[1].body)
	}
}

func TestTextAndHTMLAreAlternatives(t *testing.T) {
	document := composed(t, MessageSendRequest{To: []string{"to@example.com"}, Text: "Plain words", HTML: "<p>Rich words</p>"})
	if shape := shapeOf(t, document); shape != "multipart/alternative[text/plain,text/html]" {
		t.Fatalf("shape = %s", shape)
	}
	if plainText := leavesOf(t, document)[0].body; plainText != "Plain words" {
		t.Fatalf("plain text = %q", plainText)
	}
}

func TestAnImageWithAContentIDIsRelatedToTheHTML(t *testing.T) {
	picture := []byte("\x89PNG\r\n\x1a\n")
	document := composed(t, MessageSendRequest{
		To:          []string{"to@example.com"},
		HTML:        "<p><img src=\"cid:logo\"></p>",
		Attachments: []OutgoingAttachment{{Filename: "logo.png", ContentID: "logo", ContentBase64: base64.StdEncoding.EncodeToString(picture)}},
	})
	if shape := shapeOf(t, document); shape != "multipart/related[multipart/alternative[text/plain,text/html],image/png]" {
		t.Fatalf("shape = %s", shape)
	}
	_, parameters, _ := entityOf(t, document).Header.ContentType()
	if parameters["type"] != "multipart/alternative" {
		t.Fatalf("related type = %q", parameters["type"])
	}
	image := leavesOf(t, document)[2]
	disposition, _, _ := image.header.ContentDisposition()
	if image.header.Get("Content-Id") != "<logo>" || disposition != "inline" || image.body != string(picture) {
		t.Fatalf("content id = %q, disposition = %q, body = %q", image.header.Get("Content-Id"), disposition, image.body)
	}
}

func TestAFileIsAttachedBesideTheBody(t *testing.T) {
	document := composed(t, MessageSendRequest{
		To:          []string{"to@example.com"},
		Text:        "See the file",
		Attachments: []OutgoingAttachment{{Filename: "보고서.pdf", ContentBase64: base64.StdEncoding.EncodeToString([]byte("%PDF-1.4\n"))}},
	})
	if shape := shapeOf(t, document); shape != "multipart/mixed[text/plain,application/pdf]" {
		t.Fatalf("shape = %s", shape)
	}
	disposition, parameters, _ := leavesOf(t, document)[1].header.ContentDisposition()
	if disposition != "attachment" || parameters["filename"] != "보고서.pdf" {
		t.Fatalf("disposition = %q %v", disposition, parameters)
	}
}

func TestSenderNameReplyToAndCustomHeadersReachTheHeader(t *testing.T) {
	header := entityOf(t, composed(t, MessageSendRequest{
		FromName: "박예시",
		To:       []string{"to@example.com"},
		ReplyTo:  []string{"replies@example.com"},
		Text:     "Hello",
		Headers:  []string{"In-Reply-To: <earlier@example.com>", "X-Campaign: 가을"},
	})).Header
	from, _ := header.Text("From")
	if from != "\"박예시\" <sender@example.com>" && from != "박예시 <sender@example.com>" {
		t.Fatalf("From = %q", from)
	}
	if replyTo := header.Get("Reply-To"); replyTo != "<replies@example.com>" {
		t.Fatalf("Reply-To = %q", replyTo)
	}
	campaign, _ := header.Text("X-Campaign")
	if header.Get("In-Reply-To") != "<earlier@example.com>" || campaign != "가을" {
		t.Fatalf("custom headers = %q %q", header.Get("In-Reply-To"), campaign)
	}
}

func TestHeadersThatWouldChangeIdentityOrRoutingAreRefused(t *testing.T) {
	for _, line := range []string{"From: someone@example.com", "sender: a@example.com", "BCC: hidden@example.com", "Return-Path: <x@example.com>", "Message-ID: <x@example.com>", "Date: today", "Received: by example.com", "Content-Type: text/html", "X-Broken", "X-Folded: one\r\nTo: b@example.com"} {
		_, errorValue := createMessageDocument(composingAccount, MessageSendRequest{To: []string{"to@example.com"}, Text: "Hello", Headers: []string{line}})
		if status, isRefusal := RefusalStatus(errorValue); !isRefusal || status != http.StatusBadRequest {
			t.Fatalf("%q: error = %v", line, errorValue)
		}
	}
}

func TestAttachmentsOverTheReadLimitAreRefused(t *testing.T) {
	oversized := base64.StdEncoding.EncodeToString(make([]byte, largestAttachmentBytes/2+1))
	_, errorValue := createMessageDocument(composingAccount, MessageSendRequest{
		To:          []string{"to@example.com"},
		Text:        "Hello",
		Attachments: []OutgoingAttachment{{Filename: "a.bin", ContentBase64: oversized}, {Filename: "b.bin", ContentBase64: oversized}},
	})
	if status, isRefusal := RefusalStatus(errorValue); !isRefusal || status != http.StatusRequestEntityTooLarge {
		t.Fatalf("error = %v", errorValue)
	}
}

func TestAnAttachmentThatIsNotBase64IsRefused(t *testing.T) {
	_, errorValue := createMessageDocument(composingAccount, MessageSendRequest{
		To:          []string{"to@example.com"},
		Text:        "Hello",
		Attachments: []OutgoingAttachment{{Filename: "a.txt", ContentBase64: "not base64!"}},
	})
	if status, isRefusal := RefusalStatus(errorValue); !isRefusal || status != http.StatusBadRequest {
		t.Fatalf("error = %v", errorValue)
	}
}

func TestSendingNeedsTextOrHTML(t *testing.T) {
	if _, errorValue := ValidateMessageSendRequest(MessageSendRequest{To: []string{"to@example.com"}, Subject: "Only a subject"}); errorValue == nil {
		t.Fatal("a message with no body was accepted")
	}
	validated, errorValue := ValidateMessageSendRequest(MessageSendRequest{To: []string{"to@example.com"}, ReplyTo: []string{" replies@example.com ", "REPLIES@example.com"}, HTML: "<p>Hi</p>"})
	if errorValue != nil || len(validated.ReplyTo) != 1 {
		t.Fatalf("validated = %+v, error = %v", validated, errorValue)
	}
}
