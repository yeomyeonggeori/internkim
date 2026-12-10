package capabilityd

import (
	"cmp"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"strings"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
	"github.com/yeomyeonggeori/internkim/internal/commandline"
)

const (
	desktopReadToolName   = "desktop_read"
	desktopActToolName    = "desktop_act"
	desktopDefaultProgram = "agent-desktop"
	desktopProvider       = "desktop"
)

const desktopUnreachableMessage = "desktop_unreachable: no computer of the requester's is taking desktop work right now. " +
	"A computer takes it only while the internkim desktop app is open there, signed in as the requester, with \"Let internkim use this computer\" turned on, " +
	"and no other person's computer and no company computer can take it in their place."

type requestersComputer struct {
	service Service
	owner   string
}

func (service Service) invokeDesktopTool(ctx context.Context, request capabilities.ToolInvokeRequest) (capabilities.ToolInvokeResponse, error) {
	owner := strings.ToLower(strings.TrimSpace(request.Context.RequesterEmail))
	if owner == "" {
		return commandFailedResponse(request.ToolName, desktopProvider, "a desktop call needs a requester, because it runs on the requester's own computer"), nil
	}
	input, errorValue := decodeCommandLinesInput(request.Input)
	if errorValue != nil {
		return commandFailedResponse(request.ToolName, desktopProvider, errorValue.Error()), nil
	}
	calls, errorValue := commandline.NewCalls(commandKindByToolName[request.ToolName], cmp.Or(input.Program, desktopDefaultProgram), input.Commands, input.Text, commandline.TheRequestersComputer)
	if errorValue != nil {
		return commandFailedResponse(request.ToolName, desktopProvider, commandLinesRefusal(errorValue, desktopActToolName)), nil
	}
	run := runCommandLines(ctx, requestersComputer{service: service, owner: owner}, calls)
	interruption, isExplained := desktopInterruptionMessage(run.interruption)
	if run.interruption != nil && !isExplained {
		return capabilities.ToolInvokeResponse{}, run.interruption
	}
	if run.interruption != nil && len(run.steps) == 0 {
		return commandFailedResponse(request.ToolName, desktopProvider, interruption), nil
	}
	return commandLinesResponse(request.ToolName, desktopProvider, run, interruption)
}

func desktopInterruptionMessage(errorValue error) (string, bool) {
	switch {
	case errorValue == nil:
		return "", true
	case errors.Is(errorValue, errNoDesktopTookTheWork):
		return desktopUnreachableMessage, true
	case errors.Is(errorValue, errDesktopUnavailableOnThisHost), errors.Is(errorValue, errSnapshotTooLongAtEveryDepth):
		return errorValue.Error(), true
	default:
		return "", false
	}
}

func (computer requestersComputer) run(ctx context.Context, call commandline.Call) (commandStep, error) {
	document, errorValue := computer.service.handDesktopWorkToTheRelay(ctx, desktopWork{RequestID: newWorkID(), DesktopOwner: computer.owner, Work: call})
	if errorValue != nil {
		return commandStep{}, errorValue
	}
	var answer commandline.Answer
	if errorValue := json.Unmarshal(document, &answer); errorValue != nil {
		return commandStep{}, errors.New("the desktop answered something other than an output or a refusal: " + errorValue.Error())
	}
	return stepWithItsPicture(call, answer), nil
}

func stepWithItsPicture(call commandline.Call, answer commandline.Answer) commandStep {
	screenshot, isScreenshot := commandline.ScreenshotOf(answer.Output)
	if !isScreenshot {
		return commandStep{call: call, answer: answer}
	}
	picture, errorValue := base64.StdEncoding.DecodeString(screenshot.PNGBase64)
	if errorValue != nil {
		return commandStep{call: call, answer: answer}
	}
	answer.Output = screenshot.Remainder
	return commandStep{call: call, answer: answer, picture: picture}
}

func (computer requestersComputer) scopeOf(snapshotID string) commandline.Scope {
	return computer.service.observedWindows.scopeOf(computer.owner, snapshotID)
}

func (computer requestersComputer) remember(snapshotID string, scope commandline.Scope) {
	computer.service.observedWindows.remember(computer.owner, snapshotID, scope)
}

func (requestersComputer) holdsAfter(context.Context, commandStep) bool {
	return false
}
