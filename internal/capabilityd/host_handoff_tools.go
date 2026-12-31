package capabilityd

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

const (
	hostHandoffListToolName   = "host_handoff_list"
	hostHandoffUpdateToolName = "host_handoff_update"

	relayWaitingHandoffsPath = relayHandoffsPath + "/waiting"
	relayHandoffEndingPath   = relayHandoffsPath + "/ending"

	largestHandoffAnswerBytes = 1 << 20
)

type hostHandoffUpdateInput struct {
	HandoffID string `json:"handoffID"`
	Outcome   string `json:"outcome"`
}

type relayHandoffListing struct {
	RequesterEmail string `json:"requesterEmail"`
}

type relayHandoffEnding struct {
	HandoffID      string `json:"handoffID"`
	RequesterEmail string `json:"requesterEmail"`
	Outcome        string `json:"outcome"`
}

type relayHandoffAnswer struct {
	status   int
	document json.RawMessage
}

func (answer relayHandoffAnswer) refusal() string {
	var refused struct {
		Error string `json:"error"`
	}
	if json.Unmarshal(answer.document, &refused) != nil || refused.Error == "" {
		return fmt.Sprintf("the relay answered %d about the hand-over", answer.status)
	}
	return refused.Error
}

func (service Service) invokeHostHandoffListTool(ctx context.Context, request capabilities.ToolInvokeRequest) (capabilities.ToolInvokeResponse, error) {
	requesterEmail := requesterKeyOf(request.Context)
	if requesterEmail == "" {
		return handoffOfNobodyResponse(request.ToolName), nil
	}
	answer, errorValue := service.askTheRelayAboutHandoffs(ctx, relayWaitingHandoffsPath, relayHandoffListing{RequesterEmail: requesterEmail})
	if errorValue != nil {
		return capabilities.ToolInvokeResponse{}, errorValue
	}
	return hostHandoffResponse(request.ToolName, answer)
}

func (service Service) invokeHostHandoffUpdateTool(ctx context.Context, request capabilities.ToolInvokeRequest) (capabilities.ToolInvokeResponse, error) {
	var input hostHandoffUpdateInput
	if errorValue := json.Unmarshal(request.Input, &input); errorValue != nil {
		return capabilityInvalidInputResponse(request.ToolName, errorValue), nil
	}
	requesterEmail := requesterKeyOf(request.Context)
	if requesterEmail == "" {
		return handoffOfNobodyResponse(request.ToolName), nil
	}
	answer, errorValue := service.askTheRelayAboutHandoffs(ctx, relayHandoffEndingPath, relayHandoffEnding{
		HandoffID:      input.HandoffID,
		RequesterEmail: requesterEmail,
		Outcome:        input.Outcome,
	})
	if errorValue != nil {
		return capabilities.ToolInvokeResponse{}, errorValue
	}
	return hostHandoffResponse(request.ToolName, answer)
}

func hostHandoffResponse(toolName string, answer relayHandoffAnswer) (capabilities.ToolInvokeResponse, error) {
	switch answer.status {
	case http.StatusOK:
		return capabilitySuccessResponse(toolName, "ok", answer.document)
	case http.StatusBadRequest:
		return capabilityInvalidInputResponse(toolName, errors.New(answer.refusal())), nil
	case http.StatusNotFound:
		return capabilitydFailureResponse(toolName, "not_found", "target_resolution", answer.refusal()), nil
	case http.StatusConflict:
		return capabilitydFailureResponse(toolName, "conflict", "target_state", answer.refusal()), nil
	}
	return capabilities.ToolInvokeResponse{}, errors.New(answer.refusal())
}

func handoffOfNobodyResponse(toolName string) capabilities.ToolInvokeResponse {
	return capabilityInvalidInputResponse(toolName, errors.New("this call names no requester, and a hand-over belongs to the person it waits for"))
}

func (service Service) askTheRelayAboutHandoffs(ctx context.Context, path string, asked any) (relayHandoffAnswer, error) {
	document, errorValue := json.Marshal(asked)
	if errorValue != nil {
		return relayHandoffAnswer{}, errorValue
	}
	address := service.relayBaseURL() + path
	request, errorValue := http.NewRequestWithContext(ctx, http.MethodPost, address, bytes.NewReader(document))
	if errorValue != nil {
		return relayHandoffAnswer{}, errorValue
	}
	request.Header.Set("Content-Type", "application/json")
	response, errorValue := service.httpClient().Do(request)
	if errorValue != nil {
		return relayHandoffAnswer{}, fmt.Errorf("the relay at %s could not be asked about the hand-overs: %w", address, errorValue)
	}
	defer response.Body.Close()
	answered, errorValue := io.ReadAll(io.LimitReader(response.Body, largestHandoffAnswerBytes))
	if errorValue != nil {
		return relayHandoffAnswer{}, fmt.Errorf("the relay at %s stopped answering about the hand-overs: %w", address, errorValue)
	}
	return relayHandoffAnswer{status: response.StatusCode, document: answered}, nil
}
