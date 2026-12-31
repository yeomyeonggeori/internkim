package capabilityd

import (
	"context"
	"fmt"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

const (
	hostRunListToolName   = "host_run_list"
	hostRunGetToolName    = "host_run_get"
	hostRunRetryToolName  = "host_run_retry"
	hostRunDeleteToolName = "host_run_delete"
)

var hostRunToolAdmindPaths = map[string]string{
	hostRunListToolName:   "/runs/api/list",
	hostRunGetToolName:    "/runs/api/get",
	hostRunRetryToolName:  "/runs/api/retry",
	hostRunDeleteToolName: "/runs/api/delete",
}

func (service Service) invokeHostRunTool(ctx context.Context, request capabilities.ToolInvokeRequest) (capabilities.ToolInvokeResponse, error) {
	admindPath, isRouted := hostRunToolAdmindPaths[request.ToolName]
	if !isRouted {
		return capabilities.ToolInvokeResponse{}, fmt.Errorf("run tool is not configured: %s", request.ToolName)
	}
	return service.answerThroughAdmindAsTheRequester(ctx, request, admindPath, emptyObjectIfBlank(request.Input))
}
