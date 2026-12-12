package mail

import (
	"strconv"
	"strings"

	"github.com/emersion/go-imap/v2"
)

type MessageAttachment struct {
	PartID      string `json:"partID"`
	Filename    string `json:"filename"`
	ContentType string `json:"contentType"`
	Size        uint32 `json:"size"`
	ContentID   string `json:"contentID"`
	IsInline    bool   `json:"isInline"`
}

var bodyStructureWithDisposition = &imap.FetchItemBodyStructure{Extended: true}

func attachmentsOf(structure imap.BodyStructure) []MessageAttachment {
	attachments := []MessageAttachment{}
	if structure == nil {
		return attachments
	}
	structure.Walk(func(path []int, part imap.BodyStructure) bool {
		singlePart, isSinglePart := part.(*imap.BodyStructureSinglePart)
		if isSinglePart && isAttachmentPart(singlePart) {
			attachments = append(attachments, attachmentOf(path, singlePart))
		}
		return true
	})
	return attachments
}

func isAttachmentPart(part *imap.BodyStructureSinglePart) bool {
	return dispositionOf(part) == "attachment" || part.Filename() != "" || !isReadableTextType(part.MediaType())
}

func attachmentOf(path []int, part *imap.BodyStructureSinglePart) MessageAttachment {
	contentID := strings.Trim(strings.TrimSpace(part.ID), "<>")
	disposition := dispositionOf(part)
	return MessageAttachment{
		PartID:      partIDOf(path),
		Filename:    part.Filename(),
		ContentType: part.MediaType(),
		Size:        part.Size,
		ContentID:   contentID,
		IsInline:    disposition == "inline" || (disposition == "" && contentID != ""),
	}
}

func dispositionOf(part *imap.BodyStructureSinglePart) string {
	disposition := part.Disposition()
	if disposition == nil {
		return ""
	}
	return strings.ToLower(strings.TrimSpace(disposition.Value))
}

func partIDOf(path []int) string {
	numbers := make([]string, 0, len(path))
	for _, number := range path {
		numbers = append(numbers, strconv.Itoa(number))
	}
	return strings.Join(numbers, ".")
}

func HasFileAttachments(attachments []MessageAttachment) bool {
	for _, attachment := range attachments {
		if !attachment.showsInsideTheBody() {
			return true
		}
	}
	return false
}

func (attachment MessageAttachment) showsInsideTheBody() bool {
	return attachment.IsInline && attachment.ContentID != ""
}
