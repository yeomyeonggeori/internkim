package mail

import (
	"bytes"
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"mime/quotedprintable"
	"net/http"
	"regexp"
	"slices"
	"strconv"
	"strings"

	"github.com/emersion/go-imap/v2"
	"github.com/emersion/go-imap/v2/imapclient"
)

const largestAttachmentBytes = 25 << 20

var partIDGrammar = regexp.MustCompile(`^[1-9][0-9]*(\.[1-9][0-9]*)*$`)

type AttachmentContent struct {
	Filename      string `json:"filename"`
	ContentType   string `json:"contentType"`
	Size          int    `json:"size"`
	ContentBase64 string `json:"contentBase64"`
}

type AttachmentRefusal struct {
	Status int
	Reason string
}

func (refusal AttachmentRefusal) Error() string {
	return refusal.Reason
}

func AttachmentRefusalStatus(errorValue error) (int, bool) {
	var refusal AttachmentRefusal
	if !errors.As(errorValue, &refusal) {
		return 0, false
	}
	return refusal.Status, true
}

func readAttachmentWithClient(imapClient *imapclient.Client, mailbox string, uid uint32, partID string) (AttachmentContent, error) {
	path, errorValue := partPathOf(partID)
	if errorValue != nil {
		return AttachmentContent{}, errorValue
	}
	if _, errorValue := imapClient.Select(mailbox, &imap.SelectOptions{ReadOnly: true}).Wait(); errorValue != nil {
		return AttachmentContent{}, errorValue
	}
	part, errorValue := readablePartAt(imapClient, uid, path)
	if errorValue != nil {
		return AttachmentContent{}, errorValue
	}
	encoded, errorValue := fetchPartBody(imapClient, uid, path)
	if errorValue != nil {
		return AttachmentContent{}, errorValue
	}
	decoded, errorValue := decodedTransferEncoding(encoded, part.Encoding)
	if errorValue != nil {
		return AttachmentContent{}, fmt.Errorf("part %s does not decode as %s: %w", partID, part.Encoding, errorValue)
	}
	return AttachmentContent{
		Filename:      part.Filename(),
		ContentType:   part.MediaType(),
		Size:          len(decoded),
		ContentBase64: base64.StdEncoding.EncodeToString(decoded),
	}, nil
}

func partPathOf(partID string) ([]int, error) {
	trimmedPartID := strings.TrimSpace(partID)
	if !partIDGrammar.MatchString(trimmedPartID) {
		return nil, AttachmentRefusal{Status: http.StatusBadRequest, Reason: fmt.Sprintf("partID %q is not an IMAP part number such as 2 or 1.2", partID)}
	}
	path := []int{}
	for _, number := range strings.Split(trimmedPartID, ".") {
		parsedNumber, errorValue := strconv.Atoi(number)
		if errorValue != nil {
			return nil, AttachmentRefusal{Status: http.StatusBadRequest, Reason: fmt.Sprintf("partID %q holds a number too large for a part", partID)}
		}
		path = append(path, parsedNumber)
	}
	return path, nil
}

func readablePartAt(imapClient *imapclient.Client, uid uint32, path []int) (*imap.BodyStructureSinglePart, error) {
	message, errorValue := fetchOneMessage(imapClient, uid, &imap.FetchOptions{UID: true, BodyStructure: bodyStructureWithDisposition})
	if errorValue != nil {
		return nil, errorValue
	}
	part := singlePartAt(message.BodyStructure, path)
	if part == nil {
		return nil, AttachmentRefusal{Status: http.StatusNotFound, Reason: fmt.Sprintf("message %d has no part %s", uid, partIDOf(path))}
	}
	if part.Size > largestAttachmentBytes {
		return nil, AttachmentRefusal{
			Status: http.StatusRequestEntityTooLarge,
			Reason: fmt.Sprintf("part %s is %d bytes, over the %d bytes an attachment read returns", partIDOf(path), part.Size, largestAttachmentBytes),
		}
	}
	return part, nil
}

func singlePartAt(structure imap.BodyStructure, path []int) *imap.BodyStructureSinglePart {
	var found *imap.BodyStructureSinglePart
	if structure == nil {
		return nil
	}
	structure.Walk(func(partPath []int, part imap.BodyStructure) bool {
		singlePart, isSinglePart := part.(*imap.BodyStructureSinglePart)
		if isSinglePart && slices.Equal(partPath, path) {
			found = singlePart
		}
		return found == nil
	})
	return found
}

func fetchPartBody(imapClient *imapclient.Client, uid uint32, path []int) ([]byte, error) {
	section := partBodySection(path)
	message, errorValue := fetchOneMessage(imapClient, uid, &imap.FetchOptions{UID: true, BodySection: []*imap.FetchItemBodySection{section}})
	if errorValue != nil {
		return nil, errorValue
	}
	body := message.FindBodySection(section)
	if body == nil {
		return nil, AttachmentRefusal{Status: http.StatusNotFound, Reason: fmt.Sprintf("message %d answered no body for part %s", uid, partIDOf(path))}
	}
	return body, nil
}

func decodedTransferEncoding(encoded []byte, encoding string) ([]byte, error) {
	switch strings.ToLower(strings.TrimSpace(encoding)) {
	case "base64":
		return io.ReadAll(base64.NewDecoder(base64.StdEncoding, bytes.NewReader(bytes.TrimSpace(encoded))))
	case "quoted-printable":
		return io.ReadAll(quotedprintable.NewReader(bytes.NewReader(encoded)))
	default:
		return encoded, nil
	}
}
