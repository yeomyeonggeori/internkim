package capabilityd

import (
	"context"
	"strings"
)

type requesterMessage struct {
	ID             string                       `json:"id"`
	ConversationID string                       `json:"conversationID"`
	ParentID       string                       `json:"parentID"`
	Attachments    []requesterMessageAttachment `json:"attachments"`
	Ask            *messageQuestion             `json:"ask"`
}

type requesterMessageAttachment struct {
	Address     string `json:"id"`
	Filename    string `json:"filename"`
	ContentType string `json:"contentType"`
	SizeBytes   int64  `json:"sizeBytes"`
	Digest      string `json:"digest"`
}

func (attachment requesterMessageAttachment) shown() messageAttachmentShown {
	return messageAttachmentShown{
		FileName:    attachment.Filename,
		ContentType: attachment.ContentType,
		SizeBytes:   attachment.SizeBytes,
		Digest:      attachment.Digest,
	}
}

func (service Service) messageTheRequesterReads(ctx context.Context, requesterPubkeyHex string, messageID string) (requesterMessage, platformToolFailure, bool) {
	var answered struct {
		Message requesterMessage `json:"message"`
	}
	if errorValue := service.askChatdAsTheRequester(ctx, "requester.message.get", requesterPubkeyHex, map[string]any{"messageID": messageID}, &answered); errorValue != nil {
		return requesterMessage{}, platformToolFailureForError("message_lookup", "platform_unavailable", errorValue), true
	}
	if strings.TrimSpace(answered.Message.ID) == "" {
		return requesterMessage{}, platformToolStaticFailure("not_found", "message_lookup",
			"message "+messageID+" does not exist, was deleted, or is in a conversation the requester is not in"), true
	}
	return answered.Message, platformToolFailure{}, false
}
