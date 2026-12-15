package mail

import (
	"fmt"
	"mime"
	"net/http"
	"path/filepath"
	"strings"

	"github.com/emersion/go-message"
)

type mimePart struct {
	header   message.Header
	content  []byte
	children []mimePart
}

func messageBody(input MessageSendRequest) (mimePart, error) {
	citedNames := ContentIDsCitedBy(input.HTML)
	if errorValue := refuseUnsendableFiles(input.Files, citedNames); errorValue != nil {
		return mimePart{}, errorValue
	}
	body := readablePart(input.Text, input.HTML)
	inlineParts, fileParts := attachmentParts(input.Files, citedNames)
	if len(inlineParts) > 0 {
		body = relatedPart(body, inlineParts)
	}
	if len(fileParts) > 0 {
		body = multipartOf("mixed", map[string]string{}, append([]mimePart{body}, fileParts...))
	}
	return body, nil
}

func attachmentParts(files []AttachedFile, citedNames map[string]bool) ([]mimePart, []mimePart) {
	inlineParts, fileParts := []mimePart{}, []mimePart{}
	for _, file := range files {
		isInline := citedNames[file.Filename]
		part := attachmentPart(file, isInline)
		if isInline {
			inlineParts = append(inlineParts, part)
			continue
		}
		fileParts = append(fileParts, part)
	}
	return inlineParts, fileParts
}

func readablePart(text string, html string) mimePart {
	if html == "" {
		return readableTextPart("text/plain", text)
	}
	plainText := text
	if plainText == "" {
		plainText = PlainTextOfHTML(html)
	}
	return multipartOf("alternative", map[string]string{}, []mimePart{readableTextPart("text/plain", plainText), readableTextPart("text/html", html)})
}

func readableTextPart(mediaType string, content string) mimePart {
	var header message.Header
	header.SetContentType(mediaType, map[string]string{"charset": "utf-8"})
	header.Set("Content-Transfer-Encoding", "quoted-printable")
	return mimePart{header: header, content: []byte(content)}
}

func relatedPart(body mimePart, inlineParts []mimePart) mimePart {
	rootType, _, _ := body.header.ContentType()
	return multipartOf("related", map[string]string{"type": rootType}, append([]mimePart{body}, inlineParts...))
}

func multipartOf(subtype string, parameters map[string]string, children []mimePart) mimePart {
	var header message.Header
	header.SetContentType("multipart/"+subtype, parameters)
	return mimePart{header: header, children: children}
}

func attachmentPart(file AttachedFile, isInline bool) mimePart {
	var header message.Header
	header.SetContentType(attachmentContentType(file), map[string]string{"name": file.Filename})
	disposition := "attachment"
	if isInline {
		disposition = "inline"
	}
	header.SetContentDisposition(disposition, map[string]string{"filename": file.Filename})
	header.Set("Content-Transfer-Encoding", "base64")
	if isInline {
		header.Set("Content-ID", "<"+file.Filename+">")
	}
	return mimePart{header: header, content: file.Content}
}

func attachmentContentType(file AttachedFile) string {
	named := firstNonEmpty(namedContentType(file.ContentType), mime.TypeByExtension(strings.ToLower(filepath.Ext(file.Filename))), http.DetectContentType(file.Content))
	mediaType, _, errorValue := mime.ParseMediaType(named)
	if errorValue != nil {
		return "application/octet-stream"
	}
	return mediaType
}

func namedContentType(contentType string) string {
	if strings.HasPrefix(contentType, "application/octet-stream") {
		return ""
	}
	return contentType
}

func refuseUnsendableFiles(files []AttachedFile, citedNames map[string]bool) error {
	totalBytes := 0
	for _, file := range files {
		if strings.TrimSpace(file.Filename) == "" || strings.ContainsAny(file.Filename, "\r\n") {
			return Refusal{Status: http.StatusBadRequest, Reason: "every attachment needs a filename on one line"}
		}
		if citedNames[file.Filename] && strings.ContainsAny(file.Filename, " \t<>") {
			return Refusal{Status: http.StatusBadRequest, Reason: fmt.Sprintf("the html cites %q as cid:, and a content ID cannot hold a space or angle bracket", file.Filename)}
		}
		totalBytes += len(file.Content)
		if totalBytes > LargestAttachmentBytes {
			return Refusal{Status: http.StatusRequestEntityTooLarge, Reason: fmt.Sprintf("the attachments come to more than the %d bytes one message may carry", LargestAttachmentBytes)}
		}
	}
	return nil
}
