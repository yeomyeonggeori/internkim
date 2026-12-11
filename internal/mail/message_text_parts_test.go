package mail

import (
	"strings"
	"testing"

	"github.com/emersion/go-imap/v2"
	"github.com/yeomyeonggeori/internkim/internal/mail/mailtest"
)

type letterCase struct {
	name              string
	letter            string
	readsOnlyTextPart bool
}

func letterOf(lines ...string) string {
	return strings.Join(lines, "\r\n")
}

var letterHeader = []string{
	"From: sender@example.com",
	"To: member1@example.com",
	"Subject: Sample",
	"MIME-Version: 1.0",
}

func withLetterHeader(lines ...string) string {
	return letterOf(append(append([]string{}, letterHeader...), lines...)...)
}

var letterCases = []letterCase{
	{
		name: "plain only",
		letter: withLetterHeader(
			"Content-Type: text/plain; charset=utf-8",
			"",
			"안녕하세요, 본문입니다.",
			"",
		),
	},
	{
		name: "multipart alternative",
		letter: withLetterHeader(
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
		),
		readsOnlyTextPart: true,
	},
	{
		name: "multipart mixed with an attachment",
		letter: withLetterHeader(
			"Content-Type: multipart/mixed; boundary=outer",
			"",
			"--outer",
			"Content-Type: multipart/alternative; boundary=inner",
			"",
			"--inner",
			"Content-Type: text/plain; charset=utf-8",
			"",
			"See the attached report.",
			"--inner",
			"Content-Type: text/html; charset=utf-8",
			"",
			"<p>See the attached <b>report</b>.</p>",
			"--inner--",
			"",
			"--outer",
			"Content-Type: application/pdf; name=report.pdf",
			"Content-Disposition: attachment; filename=report.pdf",
			"Content-Transfer-Encoding: base64",
			"",
			"JVBERi0xLjQKJcfsj6IKMSAwIG9iago8PC9UeXBlL0NhdGFsb2c+PgplbmRvYmoK",
			"--outer--",
			"",
		),
		readsOnlyTextPart: true,
	},
	{
		name: "quoted-printable and base64 parts",
		letter: withLetterHeader(
			"Content-Type: multipart/alternative; boundary=frontier",
			"",
			"--frontier",
			"Content-Type: text/plain; charset=utf-8",
			"Content-Transfer-Encoding: quoted-printable",
			"",
			"=ED=9A=8C=EC=9D=98=EB=8A=94 =EC=98=A4=ED=9B=84 3=EC=8B=9C=EC=9E=85=EB=8B=88=",
			"=EB=8B=A4.",
			"--frontier",
			"Content-Type: text/html; charset=utf-8",
			"Content-Transfer-Encoding: base64",
			"",
			"PHA+7ZqM7J2Y64qUIOyYpO2bhCAz7Iuc7J6F64uI64ukLjwvcD4=",
			"--frontier--",
			"",
		),
		readsOnlyTextPart: true,
	},
	{
		name: "a charset other than UTF-8",
		letter: withLetterHeader(
			"Content-Type: multipart/mixed; boundary=frontier",
			"",
			"--frontier",
			"Content-Type: text/plain; charset=iso-8859-1",
			"Content-Transfer-Encoding: quoted-printable",
			"",
			"Caf=E9 cr=E8me br=FBl=E9e",
			"--frontier",
			"Content-Type: application/octet-stream",
			"Content-Transfer-Encoding: base64",
			"",
			"AAECAwQFBgcICQ==",
			"--frontier--",
			"",
		),
		readsOnlyTextPart: true,
	},
	{
		name: "a part without a content type",
		letter: withLetterHeader(
			"Content-Type: multipart/mixed; boundary=frontier",
			"",
			"--frontier",
			"",
			"A part nobody typed",
			"--frontier",
			"Content-Type: text/html; charset=utf-8",
			"",
			"<p>Typed HTML</p>",
			"--frontier--",
			"",
		),
		readsOnlyTextPart: true,
	},
	{
		name: "a digest whose parts default to messages",
		letter: withLetterHeader(
			"Content-Type: multipart/digest; boundary=frontier",
			"",
			"--frontier",
			"",
			"From: inner@example.com",
			"Subject: Inner",
			"",
			"Inner letter",
			"--frontier--",
			"",
		),
	},
}

func TestReadMessageAnswersWhatTheWholeLetterParsesTo(t *testing.T) {
	for _, letter := range letterCases {
		t.Run(letter.name, func(t *testing.T) {
			server := mailtest.Start(t, firstMailUser)
			server.DeliverLetter(t, firstMailUser.Username, "INBOX", letter.letter)
			wanted := ParseDocument([]byte(letter.letter))

			detail, errorValue := StandardBackend{}.ReadMessage(t.Context(), accountOn(server, firstMailUser), "INBOX", 1)
			if errorValue != nil {
				t.Fatal(errorValue)
			}
			if detail.Body != wanted.PlainText || detail.BodyHTML != wanted.HTML {
				t.Fatalf("body = %q, html = %q; the whole letter parses to body %q, html %q", detail.Body, detail.BodyHTML, wanted.PlainText, wanted.HTML)
			}
			if detail.Subject != "Sample" || detail.From != "sender@example.com" || detail.To != "member1@example.com" {
				t.Fatalf("detail = %+v; the envelope still arrives with the body", detail)
			}
		})
	}
}

func TestReadingOnlyTheTextPartsYieldsWhatTheWholeLetterParsesTo(t *testing.T) {
	for _, letter := range letterCases {
		t.Run(letter.name, func(t *testing.T) {
			server := mailtest.Start(t, firstMailUser)
			server.DeliverLetter(t, firstMailUser.Username, "INBOX", letter.letter)
			imapClient, errorValue := StandardBackend{}.openIMAPClient(accountOn(server, firstMailUser))
			if errorValue != nil {
				t.Fatal(errorValue)
			}
			defer closeIMAPClient(imapClient)
			if _, errorValue := imapClient.Select("INBOX", &imap.SelectOptions{ReadOnly: true}).Wait(); errorValue != nil {
				t.Fatal(errorValue)
			}
			message, errorValue := fetchOneMessage(imapClient, 1, &imap.FetchOptions{UID: true, BodyStructure: &imap.FetchItemBodyStructure{}})
			if errorValue != nil {
				t.Fatal(errorValue)
			}

			parts := textPartsOf(message.BodyStructure)
			document, isComplete, errorValue := readTextParts(imapClient, 1, parts)
			if errorValue != nil {
				t.Fatal(errorValue)
			}
			readsOnlyTextPart := len(parts) > 0 && isComplete
			if readsOnlyTextPart != letter.readsOnlyTextPart {
				t.Fatalf("reads only the text parts = %v, want %v (parts %+v)", readsOnlyTextPart, letter.readsOnlyTextPart, parts)
			}
			if !readsOnlyTextPart {
				return
			}
			if wanted := ParseDocument([]byte(letter.letter)); document != wanted {
				t.Fatalf("text parts read %+v; the whole letter parses to %+v", document, wanted)
			}
		})
	}
}
