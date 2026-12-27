package desktopstation

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"slices"
	"strings"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/browserstation"
	"github.com/yeomyeonggeori/internkim/internal/commandline"
)

const (
	Program                  = "agent-desktop"
	sessionVariable          = "AGENT_DESKTOP_SESSION"
	macosHelperVariable      = "AGENT_DESKTOP_MACOS_HELPER_PATH"
	argumentsRefused         = "INVALID_ARGS"
	longestUsage             = 10 * time.Second
	longestPipeClose         = 2 * time.Second
	longestQuotedComplaint   = 400
	stoppedBeforeItsAnswerIs = "agent-desktop was stopped because the call ran out of time"
)

var variablesNamingASession = []string{sessionVariable, "AGENT_DESKTOP_AGENT_ID", macosHelperVariable}

type Station struct {
	ProgramPath string
	Windows     *commandline.ObservedWindows
}

func (station Station) Answer(ctx context.Context, request browserstation.Request) browserstation.Answer {
	calls, errorValue := commandline.NewCalls(request.Kind, Program, request.Commands)
	if errorValue != nil {
		return browserstation.Answer{Refusal: errorValue.Error(), ChangesWhatItRunsOn: errors.Is(errorValue, commandline.ErrChangesWhatItRunsOn)}
	}
	return browserstation.Answer{Run: commandline.Execute(ctx, hands{station: station, request: request}, calls)}
}

type hands struct {
	station Station
	request browserstation.Request
}

func (hands hands) Run(ctx context.Context, call commandline.Call) (commandline.Step, error) {
	return hands.stepOf(ctx, call, hands.answerTo(ctx, call.Arguments, call.Text)), nil
}

func (hands hands) stepOf(ctx context.Context, call commandline.Call, answer commandline.Answer) commandline.Step {
	if refusesItsArguments(answer) {
		answer.Usage = hands.usageOf(ctx, call.Arguments[0])
	}
	return commandline.StepWithItsPicture(call, answer)
}

func (hands hands) ScopeOf(snapshotID string) commandline.Scope {
	return hands.station.Windows.ScopeOf(hands.request.Requester, snapshotID)
}

func (hands hands) Remember(snapshotID string, scope commandline.Scope) {
	hands.station.Windows.Remember(hands.request.Requester, snapshotID, scope)
}

func (hands hands) usageOf(ctx context.Context, command string) string {
	limited, cancel := context.WithTimeout(ctx, longestUsage)
	defer cancel()
	return hands.answerTo(limited, []string{command, "--help"}, "").Output
}

func (hands hands) answerTo(ctx context.Context, arguments []string, text string) commandline.Answer {
	command := exec.CommandContext(ctx, hands.station.ProgramPath, arguments...)
	command.Env = hands.environment()
	command.WaitDelay = longestPipeClose
	if text != "" {
		command.Stdin = strings.NewReader(text)
	}
	var printed, complaint bytes.Buffer
	command.Stdout, command.Stderr = &printed, &complaint
	errorValue := command.Run()
	if ctx.Err() != nil {
		return commandline.Answer{Refusal: stoppedBeforeItsAnswerIs}
	}
	if strings.TrimSpace(printed.String()) != "" {
		return commandline.Answer{Output: printed.String()}
	}
	return commandline.Answer{Refusal: fmt.Sprintf("agent-desktop ended with %v and printed no answer: %s", errorValue, quoted(complaint.String()))}
}

func quoted(complaint string) string {
	characters := []rune(strings.TrimSpace(complaint))
	return string(characters[:min(len(characters), longestQuotedComplaint)])
}

func (hands hands) environment() []string {
	environment := slices.DeleteFunc(os.Environ(), func(variable string) bool {
		name, _, _ := strings.Cut(variable, "=")
		return slices.Contains(variablesNamingASession, name)
	})
	if name := hands.request.Desktop.Name; name != "" {
		environment = append(environment, sessionVariable+"="+name)
	}
	if helperPath := hands.request.Desktop.MacOSHelperPath; helperPath != "" {
		environment = append(environment, macosHelperVariable+"="+helperPath)
	}
	return environment
}

func refusesItsArguments(answer commandline.Answer) bool {
	lines := strings.Split(strings.TrimSpace(answer.Output), "\n")
	var envelope struct {
		Error struct {
			Code string `json:"code"`
		} `json:"error"`
	}
	return json.Unmarshal([]byte(lines[len(lines)-1]), &envelope) == nil && envelope.Error.Code == argumentsRefused
}
