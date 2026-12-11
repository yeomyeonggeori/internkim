package mail

import (
	"bufio"
	"bytes"
	"net/textproto"

	"github.com/emersion/go-imap/v2"
	"github.com/emersion/go-imap/v2/imapclient"
)

var authenticationResultsSection = &imap.FetchItemBodySection{
	Specifier:    imap.PartSpecifierHeader,
	HeaderFields: []string{"Authentication-Results"},
	Peek:         true,
}

func dmarcPassedDomain(message *imapclient.FetchMessageBuffer) string {
	if message == nil {
		return ""
	}
	fromDomain := singleFromDomain(message.Envelope)
	if fromDomain == "" {
		return ""
	}
	topmostResults, isPresent := topmostAuthenticationResults(message.FindBodySection(authenticationResultsSection))
	if !isPresent || !passesDMARCFor(topmostResults, fromDomain) {
		return ""
	}
	return fromDomain
}

func singleFromDomain(envelope *imap.Envelope) string {
	if envelope == nil || len(envelope.From) != 1 {
		return ""
	}
	return normalizedDomain(envelope.From[0].Host)
}

func topmostAuthenticationResults(header []byte) (string, bool) {
	if len(bytes.TrimSpace(header)) == 0 {
		return "", false
	}
	reader := textproto.NewReader(bufio.NewReader(bytes.NewReader(withBlankLineAfter(header))))
	fields, errorValue := reader.ReadMIMEHeader()
	if errorValue != nil {
		return "", false
	}
	values := fields.Values("Authentication-Results")
	if len(values) == 0 {
		return "", false
	}
	return values[0], true
}
