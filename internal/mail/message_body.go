package mail

import (
	"encoding/base64"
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
	contents, errorValue := decodedAttachmentContents(input.Attachments)
	if errorValue != nil {
		return mimePart{}, errorValue
	}
	body := readablePart(input.Text, input.HTML)
	inlineParts, fileParts := attachmentParts(input, contents)
	if len(inlineParts) > 0 {
		body = relatedPart(body, inlineParts)
	}
	if len(fileParts) > 0 {
		body = multipartOf("mixed", map[string]string{}, append([]mimePart{body}, fileParts...))
	}
	return body, nil
}

func attachmentParts(input MessageSendRequest, contents [][]byte) ([]mimePart, []mimePart) {
	inlineParts, fileParts := []mimePart{}, []mimePart{}
	for index, attachment := range input.Attachments {
		isInline := attachment.ContentID != "" && input.HTML != ""
		part := attachmentPart(attachment, contents[index], isInline)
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

func attachmentPart(attachment OutgoingAttachment, content []byte, isInline bool) mimePart {
	var header message.Header
	header.SetContentType(attachmentContentType(attachment, content), map[string]string{"name": attachment.Filename})
	disposition := "attachment"
	if isInline {
		disposition = "inline"
	}
	header.SetContentDisposition(disposition, map[string]string{"filename": attachment.Filename})
	header.Set("Content-Transfer-Encoding", "base64")
	if attachment.ContentID != "" {
		header.Set("Content-ID", "<"+attachment.ContentID+">")
	}
	return mimePart{header: header, content: content}
}

func attachmentContentType(attachment OutgoingAttachment, content []byte) string {
	named := firstNonEmpty(attachment.ContentType, mime.TypeByExtension(strings.ToLower(filepath.Ext(attachment.Filename))), http.DetectContentType(content))
	mediaType, _, errorValue := mime.ParseMediaType(named)
	if errorValue != nil {
		return "application/octet-stream"
	}
	return mediaType
}

func decodedAttachmentContents(attachments []OutgoingAttachment) ([][]byte, error) {
	contents := make([][]byte, 0, len(attachments))
	totalBytes := 0
	for _, attachment := range attachments {
		content, errorValue := decodedAttachmentContent(attachment)
		if errorValue != nil {
			return nil, errorValue
		}
		totalBytes += len(content)
		if totalBytes > largestAttachmentBytes {
			return nil, Refusal{Status: http.StatusRequestEntityTooLarge, Reason: fmt.Sprintf("the attachments come to more than the %d bytes one message may carry", largestAttachmentBytes)}
		}
		contents = append(contents, content)
	}
	return contents, nil
}

func decodedAttachmentContent(attachment OutgoingAttachment) ([]byte, error) {
	if strings.TrimSpace(attachment.Filename) == "" || strings.ContainsAny(attachment.Filename, "\r\n") {
		return nil, Refusal{Status: http.StatusBadRequest, Reason: "every attachment needs a filename on one line"}
	}
	if strings.ContainsAny(attachment.ContentID, " \t\r\n<>") {
		return nil, Refusal{Status: http.StatusBadRequest, Reason: fmt.Sprintf("attachment %q has a contentID with a space or angle bracket in it", attachment.Filename)}
	}
	content, errorValue := base64.StdEncoding.DecodeString(strings.TrimSpace(attachment.ContentBase64))
	if errorValue != nil {
		return nil, Refusal{Status: http.StatusBadRequest, Reason: fmt.Sprintf("attachment %q is not base64: %v", attachment.Filename, errorValue)}
	}
	return content, nil
}
