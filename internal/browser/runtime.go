package browser

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os/exec"
	"slices"
	"strings"
)

type CommandRunner interface {
	Run(context.Context, string, []string) ([]byte, error)
}

type AgentBrowserRuntime struct {
	CommandPath string
	CDPURL      string
	SessionName string
	Runner      CommandRunner
}

type OSCommandRunner struct{}

func (OSCommandRunner) Run(ctx context.Context, commandPath string, arguments []string) ([]byte, error) {
	return exec.CommandContext(ctx, commandPath, arguments...).CombinedOutput()
}

func (runtime AgentBrowserRuntime) RunCommandLine(ctx context.Context, arguments []string) ([]byte, error) {
	output, errorValue := runtime.runner().Run(ctx, runtime.commandPath(), slices.Concat(runtime.sessionArguments(), arguments))
	var exited *exec.ExitError
	if errorValue == nil || (errors.As(errorValue, &exited) && len(output) > 0) {
		return output, nil
	}
	if errors.Is(errorValue, exec.ErrNotFound) {
		return nil, errors.New("agent-browser is not installed on this computer")
	}
	return output, errorValue
}

func (runtime AgentBrowserRuntime) CurrentURL(ctx context.Context) (string, error) {
	output, errorValue := runtime.RunCommandLine(ctx, []string{"get", "url", "--json"})
	if errorValue != nil {
		return "", errorValue
	}
	var answer struct {
		Data struct {
			URL string `json:"url"`
		} `json:"data"`
	}
	if errorValue := json.Unmarshal(lastJSONLineOf(output), &answer); errorValue != nil {
		return "", errors.New("agent-browser answered get url with something other than json")
	}
	currentURL := strings.TrimSpace(answer.Data.URL)
	if currentURL == "" {
		return "", errors.New("the browser shows no page")
	}
	return currentURL, nil
}

func (runtime AgentBrowserRuntime) Evaluate(ctx context.Context, script string, result any) error {
	output, errorValue := runtime.RunCommandLine(ctx, []string{"eval", script, "--json"})
	if errorValue != nil {
		return errorValue
	}
	answer := struct {
		Success bool   `json:"success"`
		Error   string `json:"error"`
		Data    struct {
			Result any `json:"result"`
		} `json:"data"`
	}{}
	answer.Data.Result = result
	if errorValue := json.Unmarshal(lastJSONLineOf(output), &answer); errorValue != nil {
		return fmt.Errorf("agent-browser answered eval in a shape it never uses: %w", errorValue)
	}
	if !answer.Success {
		return errors.New("the page did not run the script: " + answer.Error)
	}
	return nil
}

func (runtime AgentBrowserRuntime) CloseSession(ctx context.Context) error {
	_, errorValue := runtime.RunCommandLine(ctx, []string{"close"})
	return errorValue
}

func lastJSONLineOf(output []byte) []byte {
	lines := strings.Split(strings.TrimSpace(string(output)), "\n")
	for index := len(lines) - 1; index >= 0; index-- {
		if line := strings.TrimSpace(lines[index]); strings.HasPrefix(line, "{") {
			return []byte(line)
		}
	}
	return nil
}

func (runtime AgentBrowserRuntime) sessionArguments() []string {
	return []string{"--session", runtime.SessionName, "--cdp", strings.TrimRight(strings.TrimSpace(runtime.CDPURL), "/"), "--session-name", runtime.SessionName}
}

func (runtime AgentBrowserRuntime) runner() CommandRunner {
	if runtime.Runner == nil {
		return OSCommandRunner{}
	}
	return runtime.Runner
}

func (runtime AgentBrowserRuntime) commandPath() string {
	if strings.TrimSpace(runtime.CommandPath) == "" {
		return "agent-browser"
	}
	return runtime.CommandPath
}
