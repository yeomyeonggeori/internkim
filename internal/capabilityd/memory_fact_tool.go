package capabilityd

import (
	"context"
	"encoding/json"
	"net/http"
	"net/url"
	"strconv"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

const (
	memoryFactListToolName     = "memory_fact_list"
	memoryFactDeleteToolName   = "memory_fact_delete"
	memoryFactListAdmindPath   = "/memory/api/facts"
	memoryFactForgetAdmindPath = "/memory/api/facts/forget"
	memoryFactListDefaultLimit = 50
	memoryFactListMaximumLimit = 100
)

type memoryFactListInput struct {
	ScopeType string `json:"scopeType"`
	Limit     int    `json:"limit"`
	Cursor    string `json:"cursor"`
}

func (service Service) invokeMemoryFactListTool(ctx context.Context, request capabilities.ToolInvokeRequest) (capabilities.ToolInvokeResponse, error) {
	var input memoryFactListInput
	if errorValue := json.Unmarshal(emptyObjectIfBlank(request.Input), &input); errorValue != nil || input.Limit < 0 || input.Limit > memoryFactListMaximumLimit {
		return platformToolErrorResponse(request.ToolName, platformToolStaticFailure("invalid_input", "input_decode", "limit must be between 1 and 100")), nil
	}
	return service.getThroughAdmind(ctx, request, memoryFactListAdmindPath+"?"+input.query().Encode())
}

func (input memoryFactListInput) query() url.Values {
	limit := input.Limit
	if limit == 0 {
		limit = memoryFactListDefaultLimit
	}
	query := url.Values{"limit": {strconv.Itoa(limit)}}
	if input.ScopeType != "" {
		query.Set("scopeType", input.ScopeType)
	}
	if input.Cursor != "" {
		query.Set("cursor", input.Cursor)
	}
	return query
}

func (service Service) invokeMemoryFactDeleteTool(ctx context.Context, request capabilities.ToolInvokeRequest) (capabilities.ToolInvokeResponse, error) {
	status, answer, errorValue := service.postToAdmindAsTheRequester(ctx, memoryFactForgetAdmindPath, request.Context.RequesterEmail, emptyObjectIfBlank(request.Input))
	if errorValue != nil {
		return capabilities.ToolInvokeResponse{}, errorValue
	}
	if status != http.StatusOK {
		return admindToolRefusal(request.ToolName, status, answer), nil
	}
	var forgotten struct {
		FactIDs []string `json:"forgottenFactIDs"`
	}
	if errorValue := json.Unmarshal(answer, &forgotten); errorValue != nil {
		return capabilities.ToolInvokeResponse{}, errorValue
	}
	result, errorValue := json.Marshal(map[string][]string{"factIDs": forgotten.FactIDs})
	if errorValue != nil {
		return capabilities.ToolInvokeResponse{}, errorValue
	}
	return capabilitySuccessResponseFrom(request.ToolName, "ok", result, admindToolOrigin)
}
