package capabilityd

import (
	"context"
	"encoding/json"
	"errors"

	"github.com/yeomyeonggeori/internkim/internal/browserstation"
	"github.com/yeomyeonggeori/internkim/internal/capabilities"
	"github.com/yeomyeonggeori/internkim/internal/commandline"
)

const (
	desktopReadToolName = "desktop_read"
	desktopActToolName  = "desktop_act"
	desktopProgram      = "agent-desktop"
	desktopProvider     = "desktop"
)

const desktopUnreachableMessage = "desktop_unreachable: no computer of the requester's is taking desktop work right now. " +
	"A computer takes it only while the internkim desktop app is open there, signed in as the requester, with \"Let internkim use this computer\" turned on, " +
	"and no other person's computer and no company computer can take it in their place."

const desktopBusyMessage = "desktop_busy: the requester's computer is in the middle of other work of theirs, so nothing was done there. Try again shortly."

type requestersComputer struct {
	service Service
	owner   string
}

func (service Service) invokeDesktopTool(ctx context.Context, request capabilities.ToolInvokeRequest) (capabilities.ToolInvokeResponse, error) {
	owner := requesterKeyOf(request.Context)
	if owner == "" {
		return commandFailedResponse(request.ToolName, desktopProvider, "a desktop call needs a requester, because it runs on the requester's own computer"), nil
	}
	if handoff, isOpen := service.desktopHandoffs.openFor(owner); isOpen {
		return desktopInTheirHandsResponse(request.ToolName, handoff), nil
	}
	input, errorValue := decodeCommandLinesInput(request.Input)
	if errorValue != nil {
		return commandFailedResponse(request.ToolName, desktopProvider, errorValue.Error()), nil
	}
	calls, errorValue := commandline.NewCalls(commandKindByToolName[request.ToolName], desktopProgram, input.Commands)
	if errorValue != nil {
		return commandFailedResponse(request.ToolName, desktopProvider, commandLinesRefusal(errorValue, desktopActToolName)), nil
	}
	answer, errorValue := service.desktopStations().Answer(ctx, browserstation.Request{Program: desktopProgram, Requester: owner, Kind: commandKindByToolName[request.ToolName], Commands: input.Commands})
	if errors.Is(errorValue, errDesktopCannotRunIt) {
		run := commandline.Execute(ctx, requestersComputer{service: service, owner: owner}, calls)
		return commandLinesResponse(request.ToolName, desktopProvider, run, explainedDesktopInterruption)
	}
	if errorValue != nil {
		return commandLinesResponse(request.ToolName, desktopProvider, commandline.Run{Planned: len(calls), Interruption: errorValue}, explainedDesktopInterruption)
	}
	return stationResponse(request.ToolName, desktopProvider, desktopActToolName, answer)
}

func explainedDesktopInterruption(errorValue error) (string, bool) {
	switch {
	case errors.Is(errorValue, errNoDesktopTookTheWork):
		return desktopUnreachableMessage, true
	case errors.Is(errorValue, errDesktopIsBusy):
		return desktopBusyMessage, true
	case errors.Is(errorValue, errDesktopUnavailableOnThisHost), errors.Is(errorValue, commandline.ErrSnapshotTooLongAtEveryDepth), errors.Is(errorValue, errMayHaveRun), isCertainlyNotRun(errorValue):
		return errorValue.Error(), true
	default:
		return errorValue.Error(), false
	}
}

func (computer requestersComputer) Run(ctx context.Context, call commandline.Call) (commandline.Step, error) {
	work, errorValue := json.Marshal(call)
	if errorValue != nil {
		return commandline.Step{}, errorValue
	}
	document, errorValue := computer.service.handDesktopWorkToTheRelay(ctx, desktopWork{RequestID: newWorkID(), DesktopOwner: computer.owner, Work: work})
	if errorValue != nil {
		return commandline.Step{}, errorValue
	}
	var answer commandline.Answer
	if errorValue := json.Unmarshal(document, &answer); errorValue != nil {
		return commandline.Step{}, errors.New("the desktop answered something other than an output or a refusal: " + errorValue.Error())
	}
	return commandline.StepWithItsPicture(call, answer), nil
}

func (computer requestersComputer) ScopeOf(snapshotID string) commandline.Scope {
	return computer.service.observedWindows.ScopeOf(computer.owner, snapshotID)
}

func (computer requestersComputer) Remember(snapshotID string, scope commandline.Scope) {
	computer.service.observedWindows.Remember(computer.owner, snapshotID, scope)
}
