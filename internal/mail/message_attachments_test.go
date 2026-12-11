package mail

import (
	"encoding/base64"
	"net/http"
	"slices"
	"strings"
	"testing"

	"github.com/emersion/go-imap/v2"
	"github.com/yeomyeonggeori/internkim/internal/mail/mailtest"
)

func letterWithReportAttached(bodyText string) string {
	return withLetterHeader(
		"Content-Type: multipart/mixed; boundary=outer",
		"",
		"--outer",
		"Content-Type: text/plain; charset=utf-8",
		"",
		bodyText,
		"--outer",
		"Content-Type: application/pdf; name=report.pdf",
		"Content-Disposition: attachment; filename=report.pdf",
		"Content-Transfer-Encoding: base64",
		"",
		"JVBERi0xLjQK",
		"--outer--",
		"",
	)
}

var letterWithInlineLogo = withLetterHeader(
	"Content-Type: multipart/related; boundary=related",
	"",
	"--related",
	"Content-Type: text/html; charset=utf-8",
	"",
	`<p>Logo <img src="cid:logo@example.com"></p>`,
	"--related",
	"Content-Type: image/png",
	"Content-ID: <logo@example.com>",
	"Content-Transfer-Encoding: base64",
	"",
	"iVBORw0KGgo=",
	"--related--",
	"",
)

var letterWithQuotedPrintableNotes = withLetterHeader(
	"Content-Type: multipart/mixed; boundary=outer",
	"",
	"--outer",
	"Content-Type: text/plain; charset=utf-8",
	"",
	"Notes attached.",
	"--outer",
	"Content-Type: text/plain; charset=utf-8; name=notes.txt",
	"Content-Disposition: attachment; filename=notes.txt",
	"Content-Transfer-Encoding: quoted-printable",
	"",
	"caf=C3=A9 =",
	"notes",
	"--outer--",
	"",
)

func deliveredServer(t *testing.T, letters ...string) *mailtest.Server {
	t.Helper()
	server := mailtest.Start(t, firstMailUser)
	for _, letter := range letters {
		server.DeliverLetter(t, firstMailUser.Username, "INBOX", letter)
	}
	return server
}

func readsOnlyTextParts(t *testing.T, server *mailtest.Server, uid uint32) bool {
	t.Helper()
	imapClient, errorValue := StandardBackend{}.openIMAPClient(accountOn(server, firstMailUser))
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	defer closeIMAPClient(imapClient)
	if _, errorValue := imapClient.Select("INBOX", &imap.SelectOptions{ReadOnly: true}).Wait(); errorValue != nil {
		t.Fatal(errorValue)
	}
	message, errorValue := fetchOneMessage(imapClient, uid, &imap.FetchOptions{UID: true, BodyStructure: bodyStructureWithDisposition})
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	parts := textPartsOf(message.BodyStructure)
	_, isComplete, errorValue := readTextParts(imapClient, uid, parts)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	return len(parts) > 0 && isComplete
}

func readDetail(t *testing.T, server *mailtest.Server, uid uint32) MessageDetailResponse {
	t.Helper()
	detail, errorValue := StandardBackend{}.ReadMessage(t.Context(), accountOn(server, firstMailUser), "INBOX", uid)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	return detail
}

func TestReadMessageListsTheSameAttachmentsWhicheverPathReadsTheBody(t *testing.T) {
	server := deliveredServer(t, letterWithReportAttached("See the attached report."), letterWithReportAttached(""))
	if !readsOnlyTextParts(t, server, 1) || readsOnlyTextParts(t, server, 2) {
		t.Fatal("the first letter must be read by its text parts and the second by the whole letter")
	}

	byTextParts := readDetail(t, server, 1).Attachments
	byWholeLetter := readDetail(t, server, 2).Attachments

	if !slices.Equal(byTextParts, byWholeLetter) {
		t.Fatalf("text parts path = %+v, whole letter path = %+v", byTextParts, byWholeLetter)
	}
	if len(byTextParts) != 1 {
		t.Fatalf("attachments = %+v, want the report alone", byTextParts)
	}
	report := byTextParts[0]
	if report.PartID != "2" || report.Filename != "report.pdf" || report.ContentType != "application/pdf" || report.Size == 0 || report.IsInline || report.ContentID != "" {
		t.Fatalf("report = %+v", report)
	}
}

func TestReadMessageListsAnInlineImageByItsContentIDWithoutBrackets(t *testing.T) {
	server := deliveredServer(t, letterWithInlineLogo)

	attachments := readDetail(t, server, 1).Attachments

	want := []MessageAttachment{{PartID: "2", ContentType: "image/png", ContentID: "logo@example.com", IsInline: true, Size: attachments[0].Size}}
	if !slices.Equal(attachments, want) {
		t.Fatalf("attachments = %+v, want %+v", attachments, want)
	}
}

func TestReadMessageAnswersNoAttachmentsForAPlainLetter(t *testing.T) {
	server := deliveredServer(t, withLetterHeader("Content-Type: text/plain; charset=utf-8", "", "Just text.", ""))

	attachments := readDetail(t, server, 1).Attachments

	if len(attachments) != 0 {
		t.Fatalf("attachments = %#v, want none", attachments)
	}
}

func TestListMessagesMarksOnlyLettersCarryingAFile(t *testing.T) {
	server := deliveredServer(t,
		letterWithReportAttached("See the attached report."),
		letterWithInlineLogo,
		withLetterHeader("Content-Type: text/plain; charset=utf-8", "", "Just text.", ""),
	)

	listed, errorValue := StandardBackend{}.ListMessages(t.Context(), accountOn(server, firstMailUser), MessageListRequest{Mailbox: "INBOX", Limit: 10})
	if errorValue != nil {
		t.Fatal(errorValue)
	}

	hasAttachmentsByUID := map[uint32]bool{}
	for _, message := range listed.Messages {
		hasAttachmentsByUID[message.UID] = message.HasAttachments
	}
	want := map[uint32]bool{1: true, 2: false, 3: false}
	for uid, hasAttachments := range want {
		if hasAttachmentsByUID[uid] != hasAttachments {
			t.Fatalf("hasAttachments = %v, want %v", hasAttachmentsByUID, want)
		}
	}
}

func readAttachment(t *testing.T, server *mailtest.Server, uid uint32, partID string) (AttachmentContent, error) {
	t.Helper()
	return StandardBackend{}.ReadAttachment(t.Context(), accountOn(server, firstMailUser), "INBOX", uid, partID)
}

func decodedContent(t *testing.T, content AttachmentContent) string {
	t.Helper()
	decoded, errorValue := base64.StdEncoding.DecodeString(content.ContentBase64)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	return string(decoded)
}

func TestReadAttachmentDecodesABase64Part(t *testing.T) {
	server := deliveredServer(t, letterWithReportAttached("See the attached report."))

	content, errorValue := readAttachment(t, server, 1, "2")
	if errorValue != nil {
		t.Fatal(errorValue)
	}

	if decodedContent(t, content) != "%PDF-1.4\n" || content.Size != len("%PDF-1.4\n") {
		t.Fatalf("content = %+v", content)
	}
	if content.Filename != "report.pdf" || content.ContentType != "application/pdf" {
		t.Fatalf("content = %+v", content)
	}
}

func TestReadAttachmentDecodesAQuotedPrintablePart(t *testing.T) {
	server := deliveredServer(t, letterWithQuotedPrintableNotes)

	content, errorValue := readAttachment(t, server, 1, "2")
	if errorValue != nil {
		t.Fatal(errorValue)
	}

	if decodedContent(t, content) != "café notes" || content.Filename != "notes.txt" {
		t.Fatalf("content = %+v, decoded %q", content, decodedContent(t, content))
	}
}

func TestReadAttachmentRefusesAPartOverTheLimitBeforeFetchingIt(t *testing.T) {
	encodedLine := strings.Repeat("A", 76) + "\r\n"
	oversized := strings.Repeat(encodedLine, largestAttachmentBytes/len(encodedLine)+1)
	server := deliveredServer(t, withLetterHeader(
		"Content-Type: multipart/mixed; boundary=outer",
		"",
		"--outer",
		"Content-Type: text/plain; charset=utf-8",
		"",
		"A large file.",
		"--outer",
		"Content-Type: application/octet-stream; name=large.bin",
		"Content-Disposition: attachment; filename=large.bin",
		"Content-Transfer-Encoding: base64",
		"",
		oversized+"--outer--",
		"",
	))

	_, errorValue := readAttachment(t, server, 1, "2")

	status, isRefusal := AttachmentRefusalStatus(errorValue)
	if !isRefusal || status != http.StatusRequestEntityTooLarge {
		t.Fatalf("error = %v, want a refusal for its size", errorValue)
	}
}

func TestReadAttachmentRefusesAPartIDThatNamesNoPart(t *testing.T) {
	server := deliveredServer(t, letterWithReportAttached("See the attached report."))

	for partID, wantStatus := range map[string]int{"0": http.StatusBadRequest, "2.": http.StatusBadRequest, "one": http.StatusBadRequest, "9": http.StatusNotFound} {
		_, errorValue := readAttachment(t, server, 1, partID)
		if status, isRefusal := AttachmentRefusalStatus(errorValue); !isRefusal || status != wantStatus {
			t.Fatalf("partID %q: error = %v, want status %d", partID, errorValue, wantStatus)
		}
	}
}
