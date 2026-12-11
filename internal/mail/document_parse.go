package mail

import (
	"bytes"
	"errors"
	"html"
	"io"
	"mime"
	"strings"

	messagemail "github.com/emersion/go-message/mail"
)

type parsedDocument struct {
	PlainText string
	HTML      string
}

const (
	maxPreviewCharacters = 220
	maxPartBytes         = 1024 * 1024
)

func ParseDocument(document []byte) parsedDocument {
	if len(bytes.TrimSpace(document)) == 0 {
		return parsedDocument{}
	}
	reader, errorValue := messagemail.CreateReader(bytes.NewReader(document))
	if errorValue != nil && reader == nil {
		return parsedDocument{PlainText: strings.TrimSpace(string(document))}
	}
	defer reader.Close()
	result := parsedDocument{}
	for {
		part, errorValue := reader.NextPart()
		if errors.Is(errorValue, io.EOF) {
			break
		}
		if errorValue != nil || part == nil {
			continue
		}
		result = result.withPart(partContentType(part), readPartText(part))
	}
	result = result.withPlainTextFromHTML()
	if result.PlainText == "" {
		result.PlainText = strings.TrimSpace(string(document))
	}
	return result
}

func readPartText(part *messagemail.Part) string {
	body, _ := io.ReadAll(io.LimitReader(part.Body, maxPartBytes))
	return strings.TrimSpace(string(body))
}

func (document parsedDocument) withPart(contentType string, text string) parsedDocument {
	if document.PlainText == "" && contentType == "text/plain" {
		document.PlainText = text
	}
	if document.HTML == "" && contentType == "text/html" {
		document.HTML = text
	}
	return document
}

func (document parsedDocument) withPlainTextFromHTML() parsedDocument {
	if document.PlainText == "" && document.HTML != "" {
		document.PlainText = stripHTML(document.HTML)
	}
	return document
}

func partContentType(part *messagemail.Part) string {
	if part == nil || part.Header == nil {
		return ""
	}
	if header, ok := part.Header.(interface {
		ContentType() (string, map[string]string, error)
	}); ok {
		contentType, _, errorValue := header.ContentType()
		if errorValue == nil {
			return strings.ToLower(contentType)
		}
	}
	contentType, _, errorValue := mime.ParseMediaType(part.Header.Get("Content-Type"))
	if errorValue == nil {
		return strings.ToLower(contentType)
	}
	return strings.ToLower(strings.TrimSpace(part.Header.Get("Content-Type")))
}

func (document parsedDocument) previewText() string {
	if strings.TrimSpace(document.PlainText) != "" {
		return document.PlainText
	}
	return stripHTML(document.HTML)
}

func stripHTML(document string) string {
	builder := strings.Builder{}
	isTag := false
	for _, value := range document {
		switch value {
		case '<':
			isTag = true
		case '>':
			isTag = false
			builder.WriteRune(' ')
		default:
			if !isTag {
				builder.WriteRune(value)
			}
		}
	}
	return strings.Join(strings.Fields(html.UnescapeString(builder.String())), " ")
}

func Preview(body string) string {
	preview := strings.Join(strings.Fields(body), " ")
	runes := []rune(preview)
	if len(runes) > maxPreviewCharacters {
		return string(runes[:maxPreviewCharacters])
	}
	return preview
}
