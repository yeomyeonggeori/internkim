package commandline

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"
	"unicode/utf8"
)

type Runner interface {
	Run(ctx context.Context, call Call) (Step, error)
	ScopeOf(snapshotID string) Scope
	Remember(snapshotID string, scope Scope)
	HoldsAnything(ctx context.Context) bool
}

type Step struct {
	Call        Call
	Answer      Answer
	Note        string
	Picture     []byte
	PictureType string
}

type Run struct {
	Steps        []Step
	Planned      int
	Failure      string
	Interruption error
	IsHeld       bool
	Screen       string
}

const screenNotReadPrefix = "it was not read: "

const ScreenReadingStopsBeforeTheCallEnds = 10 * time.Second

var ErrSnapshotTooLongAtEveryDepth = errors.New("snapshot_too_long")

func Execute(ctx context.Context, runner Runner, calls []Call) Run {
	run := Run{Planned: len(calls)}
	for _, call := range calls {
		step, errorValue := readThrough(ctx, runner, call)
		if errorValue != nil {
			run.Interruption = errorValue
			return run
		}
		run.Steps = append(run.Steps, step)
		if run.Failure = step.Failure(); run.Failure != "" {
			break
		}
		rememberWhatItShowed(runner, step)
		if call.Acts() && runner.HoldsAnything(ctx) {
			run.IsHeld = true
			return run
		}
	}
	run.Screen = screenAfter(ctx, runner, run.actLeftUnread())
	return run
}

func readThrough(ctx context.Context, runner Runner, call Call) (Step, error) {
	step, errorValue := runner.Run(ctx, call)
	if errorValue != nil || !call.Observes() || !IsTooLong(step.Answer.Output) {
		return step, errorValue
	}
	return readShallower(ctx, runner, call, utf8.RuneCountInString(step.Answer.Output))
}

func readShallower(ctx context.Context, runner Runner, full Call, fullLength int) (Step, error) {
	narrowedBy := Programs[full.Program].Observation.NarrowedBy
	for _, depth := range ShallowerDepths {
		step, errorValue := runner.Run(ctx, full.Shallower(depth))
		if errorValue != nil {
			return Step{}, errorValue
		}
		if IsTooLong(step.Answer.Output) {
			continue
		}
		step.Note = fmt.Sprintf("the snapshot asked for is %d characters and one answer carries %d, so this one stops %d levels down; %s", fullLength, LongestObservation, depth, narrowedBy)
		return step, nil
	}
	return Step{}, fmt.Errorf("%w: the snapshot asked for is %d characters, one answer carries %d, and it is still longer one level down; %s", ErrSnapshotTooLongAtEveryDepth, fullLength, LongestObservation, narrowedBy)
}

func (step Step) Failure() string {
	if step.Answer.Refusal != "" {
		return "the computer refused this command: " + step.Answer.Refusal
	}
	envelope, errorValue := ReadEnvelope(step.Answer.Output)
	if errorValue != nil {
		return errorValue.Error()
	}
	if envelope.Succeeded() {
		return ""
	}
	failure := step.Text()
	if step.Answer.Usage == "" {
		return failure
	}
	return failure + "\n\n" + step.Call.UsageHeading() + ":\n" + strings.TrimSpace(step.Answer.Usage)
}

func (step Step) Envelope() Envelope {
	envelope, _ := ReadEnvelope(step.Answer.Output)
	return envelope
}

func (step Step) Text() string {
	output := strings.TrimSpace(step.Call.Readable(step.Answer.Output))
	if step.Note == "" {
		return output
	}
	return output + "\n\n" + step.Note
}

func rememberWhatItShowed(runner Runner, step Step) {
	envelope := step.Envelope()
	runner.Remember(envelope.Data.SnapshotID, step.Call.Scope(envelope))
}

func (run Run) actLeftUnread() *Step {
	for index := len(run.Steps) - 1; index >= 0; index-- {
		step := run.Steps[index]
		if step.Call.Observes() && step.Failure() == "" {
			return nil
		}
		if step.Call.Acts() && step.Envelope().Delivered() {
			return &run.Steps[index]
		}
	}
	return nil
}

func screenAfter(ctx context.Context, runner Runner, act *Step) string {
	if act == nil {
		return ""
	}
	observations := act.Call.ObservationsAfter(act.Envelope(), runner.ScopeOf)
	readingContext, stopReading := beforeTheCallEnds(ctx)
	defer stopReading()
	screen := ""
	for _, observation := range observations {
		answered, isSettled := screenOf(readingContext, runner, observation)
		screen = answered
		if isSettled {
			break
		}
	}
	return screen
}

func beforeTheCallEnds(ctx context.Context) (context.Context, context.CancelFunc) {
	callEnds, isLimited := ctx.Deadline()
	if !isLimited {
		return context.WithCancel(ctx)
	}
	return context.WithDeadline(ctx, callEnds.Add(-ScreenReadingStopsBeforeTheCallEnds))
}

func screenOf(ctx context.Context, runner Runner, observation Call) (string, bool) {
	step, errorValue := readThrough(ctx, runner, observation)
	if errorValue != nil {
		return screenAskedWith(observation) + screenNotReadPrefix + errorValue.Error(), true
	}
	if step.Answer.Refusal != "" {
		return screenAskedWith(observation) + screenNotReadPrefix + step.Answer.Refusal, true
	}
	if step.Failure() != "" {
		return screenAskedWith(step.Call) + step.Text(), false
	}
	rememberWhatItShowed(runner, step)
	return screenAskedWith(step.Call) + step.Text(), true
}

func screenAskedWith(observation Call) string {
	asked, _ := json.Marshal(observation.Line)
	return "the screen after the last act, read with " + string(asked) + ":\n"
}
