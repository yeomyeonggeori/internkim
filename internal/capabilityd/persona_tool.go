package capabilityd

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

const (
	personaIdentityAdmindPath = "/persona/api/identity"
	personaProfileAdmindPath  = "/persona/api/user"
	clearedFieldsName         = "clear"
)

type personaChangeRefused struct {
	reason string
}

func (refused personaChangeRefused) Error() string {
	return refused.reason
}

var personaAdmindPathByToolName = map[string]string{
	"persona_identity_get":    personaIdentityAdmindPath,
	"persona_identity_update": personaIdentityAdmindPath,
	"persona_profile_get":     personaProfileAdmindPath,
	"persona_profile_update":  personaProfileAdmindPath,
}

func personaAdmindPath(request capabilities.ToolInvokeRequest) string {
	return personaAdmindPathByToolName[strings.TrimSpace(request.ToolName)]
}

func (service Service) invokePersonaGetTool(ctx context.Context, request capabilities.ToolInvokeRequest) (capabilities.ToolInvokeResponse, error) {
	httpRequest, errorValue := http.NewRequestWithContext(ctx, http.MethodGet, admindRequesterURL(personaAdmindPath(request)), nil)
	if errorValue != nil {
		return capabilities.ToolInvokeResponse{}, errorValue
	}
	return service.answerAdmindRequesterTool(request, httpRequest, nil)
}

func (service Service) invokePersonaUpdateTool(ctx context.Context, request capabilities.ToolInvokeRequest) (capabilities.ToolInvokeResponse, error) {
	var change map[string]json.RawMessage
	if errorValue := json.Unmarshal(request.Input, &change); errorValue != nil {
		return personaLearningRefusal(request, http.StatusBadRequest, "the persona update input is not a JSON object"), nil
	}
	patch, errorValue := mergePatchOf(change)
	if refused, isRefused := errors.AsType[personaChangeRefused](errorValue); isRefused {
		return personaLearningRefusal(request, http.StatusBadRequest, refused.reason), nil
	}
	if errorValue != nil {
		return capabilities.ToolInvokeResponse{}, errorValue
	}
	path := personaAdmindPath(request)
	current, refusal, errorValue := service.readPersonaDocument(ctx, request, path)
	if errorValue != nil {
		return capabilities.ToolInvokeResponse{}, errorValue
	}
	if refusal != nil {
		return *refusal, nil
	}
	updated, errorValue := mergedPersonaDocument(current, patch)
	if errorValue != nil {
		return capabilities.ToolInvokeResponse{}, errorValue
	}
	return service.answerThroughAdmindAsTheRequester(ctx, request, path, updated)
}

func (service Service) readPersonaDocument(ctx context.Context, request capabilities.ToolInvokeRequest, path string) (json.RawMessage, *capabilities.ToolInvokeResponse, error) {
	httpRequest, errorValue := http.NewRequestWithContext(ctx, http.MethodGet, admindRequesterURL(path), nil)
	if errorValue != nil {
		return nil, nil, errorValue
	}
	response, errorValue := service.askAdmindAsTheRequester(httpRequest, request.Context.RequesterEmail)
	if errorValue != nil {
		return nil, nil, errorValue
	}
	defer response.Body.Close()
	document, errorValue := io.ReadAll(io.LimitReader(response.Body, 4<<20))
	if errorValue != nil {
		return nil, nil, errorValue
	}
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		refusal := capabilityToolFailure(admindToolOrigin, request.ToolName, response.StatusCode, json.RawMessage(document))
		return nil, &refusal, nil
	}
	return document, nil, nil
}

func mergePatchOf(change map[string]json.RawMessage) (json.RawMessage, error) {
	cleared, errorValue := clearedFieldsOf(change)
	if errorValue != nil {
		return nil, errorValue
	}
	patch := make(map[string]json.RawMessage, len(change)+len(cleared))
	for name, value := range change {
		if name != clearedFieldsName {
			patch[name] = value
		}
	}
	for _, name := range cleared {
		if _, isGiven := patch[name]; isGiven {
			return nil, personaChangeRefused{reason: fmt.Sprintf("%s is both given a value and named in clear; send it in only one of them", name)}
		}
		patch[name] = json.RawMessage("null")
	}
	return json.Marshal(patch)
}

func clearedFieldsOf(change map[string]json.RawMessage) ([]string, error) {
	listed, isListed := change[clearedFieldsName]
	if !isListed {
		return nil, nil
	}
	var cleared []string
	if errorValue := json.Unmarshal(listed, &cleared); errorValue != nil {
		return nil, personaChangeRefused{reason: "clear is a list of field names"}
	}
	return cleared, nil
}

func mergedPersonaDocument(current json.RawMessage, patch json.RawMessage) ([]byte, error) {
	var document, changes any
	if errorValue := json.Unmarshal(current, &document); errorValue != nil {
		return nil, fmt.Errorf("the persona document admind answered is not JSON: %w", errorValue)
	}
	if errorValue := json.Unmarshal(patch, &changes); errorValue != nil {
		return nil, fmt.Errorf("the persona update input is not JSON: %w", errorValue)
	}
	return json.Marshal(mergePatch(document, changes))
}

// RFC 7396, JSON Merge Patch, section 2.
func mergePatch(target any, patch any) any {
	patchObject, isPatchObject := patch.(map[string]any)
	if !isPatchObject {
		return patch
	}
	merged := map[string]any{}
	if targetObject, isTargetObject := target.(map[string]any); isTargetObject {
		for name, value := range targetObject {
			merged[name] = value
		}
	}
	for name, value := range patchObject {
		if value == nil {
			delete(merged, name)
			continue
		}
		merged[name] = mergePatch(merged[name], value)
	}
	return merged
}
