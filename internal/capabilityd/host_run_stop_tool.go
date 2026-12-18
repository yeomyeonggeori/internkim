package capabilityd

import (
	"context"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

const (
	hostRunStopToolName   = "host_run_stop"
	hostRunStopAdmindPath = "/runs/api/stop"
)

func (service Service) invokeHostRunStopTool(ctx context.Context, request capabilities.ToolInvokeRequest) (capabilities.ToolInvokeResponse, error) {
	return service.answerThroughAdmindAsTheRequester(ctx, request, hostRunStopAdmindPath, request.Input)
}
