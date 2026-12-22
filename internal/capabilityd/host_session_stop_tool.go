package capabilityd

import (
	"context"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

const (
	hostSessionStopToolName   = "host_session_stop"
	hostSessionStopAdmindPath = "/runs/api/session/stop"
)

func (service Service) invokeHostSessionStopTool(ctx context.Context, request capabilities.ToolInvokeRequest) (capabilities.ToolInvokeResponse, error) {
	return service.answerThroughAdmindAsTheRequester(ctx, request, hostSessionStopAdmindPath, request.Input)
}
