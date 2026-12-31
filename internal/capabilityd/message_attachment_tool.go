package capabilityd

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

const (
	messageAttachmentDownloadToolName = "message_attachment_download"
	relayFileAttachmentPath           = "/files/attachment"
)

type messageAttachmentDownloadInput struct {
	MessageID string `json:"messageID"`
	FileName  string `json:"fileName"`
}

type downloadableAttachment struct {
	FileName    string `json:"fileName"`
	ContentType string `json:"contentType"`
	SizeBytes   int64  `json:"sizeBytes"`
	DownloadURL string `json:"downloadURL"`
}

type messageAttachmentDownloadResult struct {
	MessageID   string                   `json:"messageID"`
	Attachments []downloadableAttachment `json:"attachments"`
}

func (service Service) invokeMessageAttachmentDownloadTool(ctx context.Context, request capabilities.ToolInvokeRequest) (capabilities.ToolInvokeResponse, error) {
	if response, isDenied := service.authorizePlatformMessageTool(ctx, request); isDenied {
		return response, nil
	}
	var input messageAttachmentDownloadInput
	if errorValue := json.Unmarshal(request.Input, &input); errorValue != nil {
		return platformToolErrorResponse(request.ToolName, platformToolStaticFailure("invalid_input", "input_decode", errorValue.Error())), nil
	}
	requesterPubkeyHex, response, isRefused := service.requesterMessengerKey(ctx, request)
	if isRefused {
		return response, nil
	}
	message, failure, hasFailure := service.messageTheRequesterReads(ctx, requesterPubkeyHex, strings.TrimSpace(input.MessageID))
	if hasFailure {
		return platformToolErrorResponse(request.ToolName, failure), nil
	}
	wanted, errorValue := attachmentsNamed(message, strings.TrimSpace(input.FileName))
	if errorValue != nil {
		return platformToolErrorResponse(request.ToolName, platformToolStaticFailure("attachment_not_found", "attachment_resolve", errorValue.Error())), nil
	}
	opened := make([]downloadableAttachment, 0, len(wanted))
	for _, attachment := range wanted {
		file, errorValue := service.openedMessageAttachment(ctx, request.Context.RequesterEmail, attachment)
		if errorValue != nil {
			return platformToolErrorResponse(request.ToolName, platformToolStaticFailure(failureCodeOf(errorValue), "attachment_open", errorValue.Error())), nil
		}
		opened = append(opened, file)
	}
	return platformToolSuccessResponse(request.ToolName, "ok", messageAttachmentDownloadResult{MessageID: message.ID, Attachments: opened})
}

func attachmentsNamed(message requesterMessage, fileName string) ([]requesterMessageAttachment, error) {
	if len(message.Attachments) == 0 {
		return nil, fmt.Errorf("message %s carries no file", message.ID)
	}
	if fileName == "" {
		return message.Attachments, nil
	}
	named := []requesterMessageAttachment{}
	carried := []string{}
	for _, attachment := range message.Attachments {
		carried = append(carried, attachment.Filename)
		if attachment.Filename == fileName {
			named = append(named, attachment)
		}
	}
	if len(named) == 0 {
		return nil, fmt.Errorf("message %s carries no %q; it carries: %s", message.ID, fileName, strings.Join(carried, ", "))
	}
	return named, nil
}

func (service Service) openedMessageAttachment(ctx context.Context, requesterEmail string, attachment requesterMessageAttachment) (downloadableAttachment, error) {
	var opened struct {
		File struct {
			Address   string `json:"address"`
			SizeBytes int64  `json:"sizeBytes"`
		} `json:"file"`
	}
	asked := relayFileAsked{Requester: requesterEmail, Path: attachment.Address, ContentType: attachment.ContentType}
	if errorValue := service.askTheRelayAboutAFile(ctx, relayFileAttachmentPath, asked, &opened); errorValue != nil {
		return downloadableAttachment{}, errorValue
	}
	return downloadableAttachment{
		FileName:    attachment.Filename,
		ContentType: attachment.ContentType,
		SizeBytes:   opened.File.SizeBytes,
		DownloadURL: opened.File.Address,
	}, nil
}
