package capabilityd

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"sync"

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
	downloadableFile
	ContentType string `json:"contentType"`
	Digest      string `json:"digest,omitempty"`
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
	downloadable, errorValue := service.downloadableAttachments(ctx, request.Context.RequesterEmail, wanted)
	if errorValue != nil {
		return platformToolErrorResponse(request.ToolName, platformToolStaticFailure(failureCodeOf(errorValue), "attachment_open", errorValue.Error())), nil
	}
	return platformToolSuccessResponse(request.ToolName, "ok", messageAttachmentDownloadResult{MessageID: message.ID, Attachments: downloadable})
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

func (service Service) downloadableAttachments(ctx context.Context, requesterEmail string, attachments []requesterMessageAttachment) ([]downloadableAttachment, error) {
	downloadable := make([]downloadableAttachment, len(attachments))
	refusals := make([]error, len(attachments))
	var asking sync.WaitGroup
	for position, attachment := range attachments {
		asking.Go(func() {
			downloadable[position], refusals[position] = service.downloadableAttachment(ctx, requesterEmail, attachment)
		})
	}
	asking.Wait()
	return downloadable, errors.Join(refusals...)
}

func (service Service) downloadableAttachment(ctx context.Context, requesterEmail string, attachment requesterMessageAttachment) (downloadableAttachment, error) {
	file, errorValue := service.downloadableThroughTheRelay(ctx, requesterEmail, relayFileAttachmentPath, attachment.Filename, map[string]string{
		"path":        attachment.Address,
		"filename":    attachment.Filename,
		"contentType": attachment.ContentType,
	})
	return downloadableAttachment{downloadableFile: file, ContentType: attachment.ContentType, Digest: attachment.Digest}, errorValue
}
