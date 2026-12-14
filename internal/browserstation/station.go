package browserstation

import (
	"context"
	"errors"
	"net/http"
	"os"
	"strings"

	"github.com/yeomyeonggeori/internkim/internal/browser"
	"github.com/yeomyeonggeori/internkim/internal/commandline"
)

const Program = "agent-browser"

type Station struct {
	Runtime browser.AgentBrowserRuntime
}

func (station Station) Answer(ctx context.Context, request Request) Answer {
	calls, errorValue := commandline.NewCalls(request.Kind, Program, request.Commands)
	if errorValue != nil {
		return Answer{Refusal: errorValue.Error(), ChangesWhatItRunsOn: errors.Is(errorValue, commandline.ErrChangesWhatItRunsOn)}
	}
	return Answer{Run: commandline.Execute(ctx, station, calls)}
}

func (station Station) Run(ctx context.Context, call commandline.Call) (commandline.Step, error) {
	output, errorValue := station.Runtime.RunCommandLine(ctx, call.Arguments)
	if errorValue != nil {
		return commandline.Step{}, errorValue
	}
	step := commandline.Step{Call: call, Answer: commandline.Answer{Output: string(output)}}
	if call.Observes() && step.Envelope().Succeeded() {
		step.Note = station.framesOfThePage(ctx).note()
	}
	return stepWithTheSavedPicture(step), nil
}

func stepWithTheSavedPicture(step commandline.Step) commandline.Step {
	savedPath := step.Envelope().Data.Path
	if !step.Call.WritesAPicture() || savedPath == "" || !step.Envelope().Succeeded() {
		return step
	}
	picture, errorValue := os.ReadFile(savedPath)
	if errorValue != nil {
		return step
	}
	_ = os.Remove(savedPath)
	pictureType := http.DetectContentType(picture)
	if !strings.HasPrefix(pictureType, "image/") {
		return step
	}
	step.Picture, step.PictureType = picture, pictureType
	return step
}

func (Station) ScopeOf(string) commandline.Scope {
	return commandline.Scope{}
}

func (Station) Remember(string, commandline.Scope) {}
