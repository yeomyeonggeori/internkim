package capabilityd

import (
	"context"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

const (
	hostRunContentRequestToolName   = "host_run_content_request"
	hostRunContentRequestAdmindPath = "/runs/api/content/request"
	hostRunContentDecideToolName    = "host_run_content_decide"
	hostRunContentDecideAdmindPath  = "/runs/api/content/decide"
)

func (service Service) invokeHostRunContentRequestTool(ctx context.Context, request capabilities.ToolInvokeRequest) (capabilities.ToolInvokeResponse, error) {
	return service.answerThroughAdmindAsTheRequester(ctx, request, hostRunContentRequestAdmindPath, request.Input)
}

func (service Service) invokeHostRunContentDecideTool(ctx context.Context, request capabilities.ToolInvokeRequest) (capabilities.ToolInvokeResponse, error) {
	return service.answerThroughAdmindAsTheRequester(ctx, request, hostRunContentDecideAdmindPath, request.Input)
}
