package capabilityd

import (
	"context"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

func (service Service) directMessageAttachments(ctx context.Context, request capabilities.ToolInvokeRequest, paths []string) ([]keptMessengerAttachment, platformToolFailure, bool) {
	if len(paths) == 0 {
		return nil, platformToolFailure{}, false
	}
	if !speaksAsTheRequester(request.Context) {
		return nil, platformToolStaticFailure("attachments_unsupported", "input_decode",
			"a direct message sent under the agent's name carries no files; nothing was sent"), true
	}
	return service.resolvePlatformMessageAttachments(ctx, request, paths, keptUnderTheRequester)
}
