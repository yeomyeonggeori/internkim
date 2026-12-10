package browserstation

import (
	"context"
	"errors"
	"log"
	"net/http"
	"os"
	"strings"

	"github.com/yeomyeonggeori/internkim/internal/browser"
	"github.com/yeomyeonggeori/internkim/internal/commandline"
)

const Program = "agent-browser"

type Station struct {
	Runtime browser.AgentBrowserRuntime
	Guard   Guard
}

func (station Station) Answer(ctx context.Context, request Request) Answer {
	sent, unsent := station.resend(ctx, request.Resend)
	if unsent != nil {
		return Answer{Sent: sent, Unsent: unsent}
	}
	answer := station.run(ctx, request)
	answer.Sent = sent
	return answer
}

func (station Station) resend(ctx context.Context, approved []browser.HeldRequest) ([]browser.WithheldRequest, *Unsent) {
	sent := []browser.WithheldRequest{}
	for _, held := range approved {
		navigate := func() error {
			return station.Runtime.Open(ctx, held.Request.URL)
		}
		if errorValue := station.Guard.Resend(ctx, held.Request, held.Body, navigate); errorValue != nil {
			return sent, &Unsent{Request: held.Request, Reason: errorValue.Error()}
		}
		sent = append(sent, held.Request)
	}
	return sent, nil
}

func (station Station) run(ctx context.Context, request Request) Answer {
	if earlier := station.takeWithheld(); len(earlier) > 0 {
		return Answer{Withheld: earlier}
	}
	calls, errorValue := commandline.NewCalls(request.Kind, Program, request.Commands, commandline.TheCompanyComputer)
	if errorValue != nil {
		return Answer{Refusal: errorValue.Error(), ChangesWhatItRunsOn: errors.Is(errorValue, commandline.ErrChangesWhatItRunsOn)}
	}
	running := &stationRun{station: station}
	run := commandline.Execute(ctx, running, calls[min(max(request.ResumeAt, 0), len(calls)):])
	if run.IsHeld || running.HoldsAnything(ctx) {
		return Answer{Run: run, Withheld: running.held}
	}
	return Answer{Run: run}
}

func (station Station) takeWithheld() []browser.HeldRequest {
	guarded := station.Guard.TakeWithheld()
	if guarded.WithheldBeacons > 0 {
		log.Printf("tool.browser.beacons_withheld: count=%d", guarded.WithheldBeacons)
	}
	return guarded.Held
}

type stationRun struct {
	station Station
	held    []browser.HeldRequest
}

func (running *stationRun) Run(ctx context.Context, call commandline.Call) (commandline.Step, error) {
	output, errorValue := running.station.Runtime.RunCommandLine(ctx, call.Arguments)
	if errorValue != nil {
		return commandline.Step{}, errorValue
	}
	step := commandline.Step{Call: call, Answer: commandline.Answer{Output: string(output)}}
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

func (*stationRun) ScopeOf(string) commandline.Scope {
	return commandline.Scope{}
}

func (*stationRun) Remember(string, commandline.Scope) {}

func (running *stationRun) HoldsAnything(ctx context.Context) bool {
	running.station.Guard.Settle(ctx)
	running.held = running.station.takeWithheld()
	return len(running.held) > 0
}
