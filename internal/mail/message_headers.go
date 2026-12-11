package mail

import (
	"fmt"
	"net/http"
	"regexp"
	"strings"
)

type headerField struct {
	name  string
	value string
}

var headerFieldNameGrammar = regexp.MustCompile(`^[!-9;-~]+$`)

var headersTheMailServiceWrites = map[string]bool{
	"bcc":                       true,
	"cc":                        true,
	"content-disposition":       true,
	"content-id":                true,
	"content-transfer-encoding": true,
	"content-type":              true,
	"date":                      true,
	"dkim-signature":            true,
	"from":                      true,
	"message-id":                true,
	"mime-version":              true,
	"received":                  true,
	"reply-to":                  true,
	"resent-bcc":                true,
	"resent-cc":                 true,
	"resent-date":               true,
	"resent-from":               true,
	"resent-message-id":         true,
	"resent-sender":             true,
	"resent-to":                 true,
	"return-path":               true,
	"sender":                    true,
	"subject":                   true,
	"to":                        true,
}

func customHeaderFields(lines []string) ([]headerField, error) {
	fields := make([]headerField, 0, len(lines))
	for _, line := range lines {
		field, errorValue := customHeaderField(line)
		if errorValue != nil {
			return nil, errorValue
		}
		fields = append(fields, field)
	}
	return fields, nil
}

func customHeaderField(line string) (headerField, error) {
	name, value, hasColon := strings.Cut(line, ":")
	name = strings.TrimSpace(name)
	value = strings.TrimSpace(value)
	if !hasColon || !headerFieldNameGrammar.MatchString(name) {
		return headerField{}, Refusal{Status: http.StatusBadRequest, Reason: fmt.Sprintf("header %q is not a 'Name: value' line", line)}
	}
	if strings.ContainsAny(value, "\r\n") {
		return headerField{}, Refusal{Status: http.StatusBadRequest, Reason: fmt.Sprintf("header %s holds a line break", name)}
	}
	if headersTheMailServiceWrites[strings.ToLower(name)] {
		return headerField{}, Refusal{Status: http.StatusBadRequest, Reason: fmt.Sprintf("header %s is written by the mail service from the message's own fields, so it cannot be given", name)}
	}
	return headerField{name: name, value: value}, nil
}
