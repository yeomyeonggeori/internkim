package capabilityd

import (
	"context"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

func (service Service) directMessageAttachments(ctx context.Context, request capabilities.ToolInvokeRequest, input platformMessageSendInput) ([]keptMessengerAttachment, platformToolFailure, bool) {
	owner := keptUnderTheAgent
	if isDirectMessageFromTheRequester(request.Context, input) {
		owner = keptUnderTheRequester
	}
	return service.resolvePlatformMessageAttachments(ctx, request, input.Attachments, owner)
}
