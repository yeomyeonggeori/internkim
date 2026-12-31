package capabilityd

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

const (
	hostRunApproveToolName    = "host_run_approve"
	hostRunApproveAdmindPath  = "/runs/api/approve"
	hostRunHeldCallAdmindPath = "/runs/api/held-call"
)

type hostRunApproveInput struct {
	TaskRunID string `json:"taskRunID"`
	HoldID    string `json:"holdID"`
	Decision  string `json:"decision"`
}

type runHeldCall struct {
	capabilities.AwaitedCall
	HoldID string `json:"holdID"`
}

func (service Service) invokeHostRunApproveTool(ctx context.Context, request capabilities.ToolInvokeRequest) (capabilities.ToolInvokeResponse, error) {
	if !isOrderedByTheRequesterDirectly(request.Context) {
		return hostRunApproveDenied(request, "a held call is approved or rejected by the person who asked for the run, and this call was not made by them"), nil
	}
	var input hostRunApproveInput
	if errorValue := json.Unmarshal(emptyObjectIfBlank(request.Input), &input); errorValue != nil || input.TaskRunID == "" || input.HoldID == "" {
		return platformToolErrorResponse(request.ToolName, platformToolStaticFailure("invalid_input", "input_decode", "an answer names the run's taskRunID and the holdID of the call it holds")), nil
	}
	held, refusal, errorValue := service.callHeldByRun(ctx, request, input.TaskRunID)
	if errorValue != nil {
		return capabilities.ToolInvokeResponse{}, errorValue
	}
	if refusal != nil {
		return *refusal, nil
	}
	if !held.MayBeAnsweredWith(permissionsTheRequesterGave(request)) {
		return hostRunApproveDenied(request, held.RefusalToAnswer()), nil
	}
	return service.answerThroughAdmindAsTheRequester(ctx, request, hostRunApproveAdmindPath, request.Input)
}

func (service Service) callHeldByRun(ctx context.Context, request capabilities.ToolInvokeRequest, taskRunID string) (runHeldCall, *capabilities.ToolInvokeResponse, error) {
	body, errorValue := json.Marshal(map[string]string{"taskRunID": taskRunID})
	if errorValue != nil {
		return runHeldCall{}, nil, errorValue
	}
	status, answer, errorValue := service.postToAdmindAsTheRequester(ctx, hostRunHeldCallAdmindPath, request.Context.RequesterEmail, body)
	if errorValue != nil {
		return runHeldCall{}, nil, errorValue
	}
	if status != http.StatusOK {
		refusal := admindToolRefusal(request.ToolName, status, answer)
		return runHeldCall{}, &refusal, nil
	}
	var held runHeldCall
	if errorValue := json.Unmarshal(answer, &held); errorValue != nil {
		return runHeldCall{}, nil, fmt.Errorf("the held call admind answered is not JSON: %w", errorValue)
	}
	return held, nil, nil
}

func hostRunApproveDenied(request capabilities.ToolInvokeRequest, reason string) capabilities.ToolInvokeResponse {
	return platformToolDeniedResponse(request.ToolName, platformToolStaticFailure("requester_answer_required", "authorization", reason))
}
