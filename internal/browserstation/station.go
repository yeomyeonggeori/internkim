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
	Runtime  browser.AgentBrowserRuntime
	Desk     *desk
	Files    placedFiles
	Choosers fileChoosers

	timesTakenBefore int
}

func (station Station) Answer(ctx context.Context, request Request) Answer {
	calls, errorValue := commandline.NewCalls(request.Kind, Program, request.Commands)
	if errorValue != nil {
		return Answer{Refusal: errorValue.Error(), ChangesWhatItRunsOn: errors.Is(errorValue, commandline.ErrChangesWhatItRunsOn)}
	}
	station.timesTakenBefore = station.Desk.timesTakenSoFar()
	return Answer{Run: station.notingAnOpenedChooser(commandline.Execute(ctx, station, calls))}
}

func (station Station) Run(ctx context.Context, call commandline.Call) (commandline.Step, error) {
	endTurn, errorValue := station.Desk.takeATurn(station.timesTakenBefore)
	if errorValue != nil {
		return commandline.Step{}, errorValue
	}
	defer endTurn()
	placed, errorValue := call.WithFilesAt(station.Files.pathOf)
	if errorValue != nil {
		return commandline.Step{Call: call, Answer: commandline.Answer{Refusal: errorValue.Error()}}, nil
	}
	station.coverNewPages(ctx, call)
	entered := station.cornerOfTheFrameEnteredBy(ctx, call)
	station.showTheStep(ctx, call, false)
	output, errorValue := station.Runtime.RunCommandLine(ctx, placed.Arguments)
	if errorValue != nil {
		return commandline.Step{}, errorValue
	}
	step := station.uploadThroughTheChooser(ctx, commandline.Step{Call: placed, Answer: commandline.Answer{Output: string(output)}})
	station.Desk.followTheFrame(step, entered)
	station.showTheStep(ctx, call, true)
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
