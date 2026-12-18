package capabilityd

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

const desktopRunToolName = "desktop_run"

const shellCapability = "shell"

const desktopRunsNoShellMessage = "desktop_run_unsupported: the internkim desktop app on the requester's computer is too old to run a command, so nothing was run; it runs commands once they update the app."

type desktopRunInput struct {
	Command string `json:"command"`
}

type shellWork struct {
	RequestID string `json:"requestID"`
	Command   string `json:"command"`
}

type shellAnswer struct {
	RequestID string `json:"requestID"`
	ExitCode  *int   `json:"exitCode"`
	Stdout    string `json:"stdout"`
	Stderr    string `json:"stderr"`
	Error     string `json:"error"`
}

type desktopRunResult struct {
	ExitCode *int   `json:"exitCode"`
	Stdout   string `json:"stdout"`
	Stderr   string `json:"stderr"`
}

func (service Service) invokeDesktopRunTool(ctx context.Context, request capabilities.ToolInvokeRequest) (capabilities.ToolInvokeResponse, error) {
	owner := requesterKeyOf(request.Context)
	if owner == "" {
		return commandFailedResponse(request.ToolName, desktopProvider, "a desktop call needs a requester, because it runs on the requester's own computer"), nil
	}
	if handoff, isOpen := service.desktopHandoffs.openFor(owner); isOpen {
		return desktopInTheirHandsResponse(request.ToolName, handoff), nil
	}
	command, errorValue := commandOf(request.Input)
	if errorValue != nil {
		return commandFailedResponse(request.ToolName, desktopProvider, errorValue.Error()), nil
	}
	answer, errorValue := service.runOnTheRequestersShell(ctx, owner, command)
	if errorValue != nil {
		return desktopRunInterruptedResponse(request.ToolName, errorValue)
	}
	if answer.Error != "" {
		return commandFailedResponse(request.ToolName, desktopProvider, "the requester's computer did not run the command: "+answer.Error), nil
	}
	return desktopRunResponse(request.ToolName, answer)
}

func commandOf(input json.RawMessage) (string, error) {
	var decoded desktopRunInput
	if errorValue := json.Unmarshal(input, &decoded); errorValue != nil {
		return "", errors.New("the tool input is not valid json: " + errorValue.Error())
	}
	command := strings.TrimSpace(decoded.Command)
	if command == "" {
		return "", errors.New("command is empty; it is one shell command line")
	}
	return command, nil
}

func (service Service) runOnTheRequestersShell(ctx context.Context, owner string, command string) (shellAnswer, error) {
	requestID := newWorkID()
	work, errorValue := json.Marshal(shellWork{RequestID: requestID, Command: command})
	if errorValue != nil {
		return shellAnswer{}, errorValue
	}
	document, errorValue := service.handDesktopWorkToTheRelay(ctx, desktopWork{RequestID: requestID, DesktopOwner: owner, Needs: shellCapability, Work: work})
	if errorValue != nil {
		return shellAnswer{}, errorValue
	}
	var answer shellAnswer
	if errorValue := json.Unmarshal(document, &answer); errorValue != nil {
		return shellAnswer{}, fmt.Errorf("%w: the requester's computer answered something other than a command's result: %v", errMayHaveRun, errorValue)
	}
	return answer, nil
}

func desktopRunInterruptedResponse(toolName string, errorValue error) (capabilities.ToolInvokeResponse, error) {
	switch {
	case errors.Is(errorValue, errDesktopCannotRunIt):
		return commandFailedResponse(toolName, desktopProvider, desktopRunsNoShellMessage), nil
	case errors.Is(errorValue, errNoDesktopTookTheWork):
		return commandFailedResponse(toolName, desktopProvider, desktopUnreachableMessage), nil
	case errors.Is(errorValue, errDesktopIsBusy):
		return commandFailedResponse(toolName, desktopProvider, desktopBusyMessage), nil
	case isDesktopWorkNotRun(errorValue):
		return commandFailedResponse(toolName, desktopProvider, errorValue.Error()), nil
	default:
		return commandFailedResponse(toolName, desktopProvider, "it is not known whether the command ran on the requester's computer: "+errorValue.Error()), nil
	}
}

func desktopRunResponse(toolName string, answer shellAnswer) (capabilities.ToolInvokeResponse, error) {
	result := desktopRunResult{ExitCode: answer.ExitCode, Stdout: answer.Stdout, Stderr: answer.Stderr}
	document, errorValue := json.Marshal(result)
	if errorValue != nil {
		return capabilities.ToolInvokeResponse{}, errorValue
	}
	return capabilitySuccessResponseFrom(toolName, "ok", document, capabilityResponseOrigin{
		Provider:        desktopProvider,
		SelectedBackend: capabilities.LLMBackendDevice,
		Content:         result.readable(),
	})
}

func (result desktopRunResult) readable() string {
	exitCode := "none, a signal ended it"
	if result.ExitCode != nil {
		exitCode = fmt.Sprint(*result.ExitCode)
	}
	return "exitCode=" + exitCode + "\nstdout:\n" + result.Stdout + "\nstderr:\n" + result.Stderr
}
