package capabilityd

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"strings"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
	"github.com/yeomyeonggeori/internkim/internal/commandline"
)

const desktopHandoffToolName = "desktop_handoff"

type desktopHandoffInput struct {
	Because string `json:"because"`
	Step    string `json:"step"`
	App     string `json:"app"`
	Handoff string `json:"handoff"`
}

type desktopHandoffResult struct {
	Ended string `json:"ended"`
}

func (service Service) invokeDesktopHandoffTool(ctx context.Context, request capabilities.ToolInvokeRequest) (capabilities.ToolInvokeResponse, error) {
	var input desktopHandoffInput
	if errorValue := decodeBrowserToolInput(request.Input, &input); errorValue != nil {
		return capabilityInvalidInputResponse(request.ToolName, errorValue), nil
	}
	if handoffID := strings.TrimSpace(input.Handoff); handoffID != "" {
		return service.reportTheHandedBackDesktop(ctx, request, handoffID)
	}
	return service.handTheDesktopOver(ctx, request, input), nil
}

func (service Service) handTheDesktopOver(ctx context.Context, request capabilities.ToolInvokeRequest, input desktopHandoffInput) capabilities.ToolInvokeResponse {
	requester := requesterKeyOf(request.Context)
	if requester == "" || strings.TrimSpace(request.Context.ConversationID) == "" {
		return commandFailedResponse(request.ToolName, desktopProvider, nobodyToHandOverToMessage)
	}
	if open, isOpen := service.desktopHandoffs.openFor(requester); isOpen {
		return desktopInTheirHandsResponse(request.ToolName, open)
	}
	if refusal := service.bringForward(ctx, requester, strings.TrimSpace(input.App)); refusal != "" {
		return commandFailedResponse(request.ToolName, desktopProvider, refusal+"; nothing was handed over")
	}
	handoff := openHandoff{
		handoffID: newWorkID(),
		requester: requester,
		place:     theRequestersDesktop,
		because:   input.Because,
		step:      input.Step,
		app:       strings.TrimSpace(input.App),
		expiresAt: time.Now().Add(browserHandoffLifetime),
	}
	if errorValue := service.registerHandoffWithTheRelay(ctx, handoff); errorValue != nil {
		return commandFailedResponse(request.ToolName, desktopProvider, errorValue.Error()+"; nothing was handed over")
	}
	service.desktopHandoffs.open(handoff)
	log.Printf("tool.desktop.handed_over: handoff=%s because=%s expiresAt=%s", handoff.handoffID, handoff.because, handoff.expiresAt.UTC().Format(time.RFC3339))
	go service.watchUntilItEnds(service.desktopHandoffs, handoff, service.letGoOfTheDesktop)
	return handoffRequiredResponse(request.ToolName, handoff)
}

func (service Service) bringForward(ctx context.Context, requester string, app string) string {
	line := []string{"status"}
	if app != "" {
		line = []string{"launch", "--activate", "--headed", "--app", app}
	}
	call, errorValue := commandline.NewCall(commandline.KindAct, desktopProgram, line)
	if errorValue != nil {
		return errorValue.Error()
	}
	step, errorValue := requestersComputer{service: service, owner: requester}.Run(ctx, call)
	if errorValue != nil {
		explanation, _ := explainedDesktopInterruption(errorValue)
		return explanation
	}
	return step.Failure()
}

func (service Service) letGoOfTheDesktop(handoff openHandoff) {
	if _, isEnded := service.desktopHandoffs.end(handoff.requester, handoff.handoffID); isEnded {
		log.Printf("tool.desktop.handed_back: handoff=%s", handoff.handoffID)
	}
}

func (service Service) reportTheHandedBackDesktop(ctx context.Context, request capabilities.ToolInvokeRequest, handoffID string) (capabilities.ToolInvokeResponse, error) {
	if !isCarriedOutOnAHold(request) {
		return commandFailedResponse(request.ToolName, desktopProvider, handoffInputField+" is set only by the runtime once the requester takes the step; call "+desktopHandoffToolName+" without it"), nil
	}
	if refusal, isRefused := service.refusalUnlessTheLedgerRedeems(ctx, request); isRefused {
		return refusal, nil
	}
	status, errorValue := service.handoffStatusAtTheRelay(ctx, handoffID)
	if errorValue != nil {
		return commandFailedResponse(request.ToolName, desktopProvider, errorValue.Error()), nil
	}
	service.letGoOfTheDesktop(openHandoff{requester: requesterKeyOf(request.Context), handoffID: handoffID})
	document, errorValue := json.Marshal(desktopHandoffResult{Ended: status.endedAs()})
	if errorValue != nil {
		return capabilities.ToolInvokeResponse{}, errorValue
	}
	return capabilitySuccessResponseFrom(request.ToolName, "ok", document, capabilityResponseOrigin{
		Provider:        desktopProvider,
		SelectedBackend: capabilities.LLMBackendDevice,
	})
}

func desktopInTheirHandsResponse(toolName string, handoff openHandoff) capabilities.ToolInvokeResponse {
	return commandFailedResponse(toolName, desktopProvider, fmt.Sprintf(
		"the requester is doing a step on their computer themselves until they say it is done or the hand-over ends at %s, so nothing was done there; wait for the hand-over to end",
		handoff.expiresAt.UTC().Format(time.RFC3339)))
}
