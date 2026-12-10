package capabilityd

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
	"github.com/yeomyeonggeori/internkim/internal/commandline"
)

type commandLinesInput struct {
	Program  string     `json:"program"`
	Commands [][]string `json:"commands"`
	Text     string     `json:"text"`
}

var commandKindByToolName = map[string]commandline.Kind{
	desktopReadToolName: commandline.KindRead,
	desktopActToolName:  commandline.KindAct,
	browserReadToolName: commandline.KindRead,
	browserActToolName:  commandline.KindAct,
}

type commandPlace interface {
	run(ctx context.Context, call commandline.Call) (commandStep, error)
	scopeOf(snapshotID string) commandline.Scope
	remember(snapshotID string, scope commandline.Scope)
	holdsAnything(ctx context.Context) bool
}

type commandStep struct {
	call        commandline.Call
	answer      commandline.Answer
	note        string
	picture     []byte
	pictureType string
}

type commandRun struct {
	steps        []commandStep
	planned      int
	failure      string
	interruption error
	isHeld       bool
	screen       string
}

type commandLinesResult struct {
	Output      string                     `json:"output"`
	Attachments []workspaceImageAttachment `json:"attachments,omitempty"`
}

const screenNotReadPrefix = "it was not read: "

const screenReadingStopsBeforeTheCallEnds = 10 * time.Second

var errSnapshotTooLongAtEveryDepth = errors.New("snapshot_too_long")

func runCommandLines(ctx context.Context, place commandPlace, calls []commandline.Call) commandRun {
	run := commandRun{planned: len(calls)}
	for _, call := range calls {
		step, errorValue := readThrough(ctx, place, call)
		if errorValue != nil {
			run.interruption = errorValue
			return run
		}
		run.steps = append(run.steps, step)
		if run.failure = step.failure(); run.failure != "" {
			break
		}
		rememberWhatItShowed(place, step)
		if call.Acts() && place.holdsAnything(ctx) {
			run.isHeld = true
			return run
		}
	}
	run.screen = screenAfter(ctx, place, run.actLeftUnread())
	return run
}

func readThrough(ctx context.Context, place commandPlace, call commandline.Call) (commandStep, error) {
	step, errorValue := place.run(ctx, call)
	if errorValue != nil || !call.Observes() || !commandline.IsTooLong(step.answer.Output) {
		return step, errorValue
	}
	return readShallower(ctx, place, call, utf8.RuneCountInString(step.answer.Output))
}

func readShallower(ctx context.Context, place commandPlace, full commandline.Call, fullLength int) (commandStep, error) {
	narrowedBy := commandline.Programs[full.Program].Observation.NarrowedBy
	for _, depth := range commandline.ShallowerDepths {
		step, errorValue := place.run(ctx, full.Shallower(depth))
		if errorValue != nil {
			return commandStep{}, errorValue
		}
		if commandline.IsTooLong(step.answer.Output) {
			continue
		}
		step.note = fmt.Sprintf("the snapshot asked for is %d characters and one answer carries %d, so this one stops %d levels down; %s", fullLength, commandline.LongestObservation, depth, narrowedBy)
		return step, nil
	}
	return commandStep{}, fmt.Errorf("%w: the snapshot asked for is %d characters, one answer carries %d, and it is still longer one level down; %s", errSnapshotTooLongAtEveryDepth, fullLength, commandline.LongestObservation, narrowedBy)
}

func (step commandStep) failure() string {
	if step.answer.Refusal != "" {
		return "the computer refused this command: " + step.answer.Refusal
	}
	envelope, errorValue := commandline.ReadEnvelope(step.answer.Output)
	if errorValue != nil {
		return errorValue.Error()
	}
	if envelope.Succeeded() {
		return ""
	}
	failure := step.text()
	if step.answer.Usage == "" {
		return failure
	}
	return failure + "\n\n" + step.call.UsageHeading() + ":\n" + strings.TrimSpace(step.answer.Usage)
}

func (step commandStep) envelope() commandline.Envelope {
	envelope, _ := commandline.ReadEnvelope(step.answer.Output)
	return envelope
}

func (step commandStep) text() string {
	output := strings.TrimSpace(step.call.Readable(step.answer.Output))
	if step.note == "" {
		return output
	}
	return output + "\n\n" + step.note
}

func rememberWhatItShowed(place commandPlace, step commandStep) {
	envelope := step.envelope()
	place.remember(envelope.Data.SnapshotID, step.call.Scope(envelope))
}

func (run commandRun) actLeftUnread() *commandStep {
	for index := len(run.steps) - 1; index >= 0; index-- {
		step := run.steps[index]
		if step.call.Observes() && step.failure() == "" {
			return nil
		}
		if step.call.Acts() && step.envelope().Delivered() {
			return &run.steps[index]
		}
	}
	return nil
}

func screenAfter(ctx context.Context, place commandPlace, act *commandStep) string {
	if act == nil {
		return ""
	}
	observations := act.call.ObservationsAfter(act.envelope(), place.scopeOf)
	readingContext, stopReading := beforeTheCallEnds(ctx)
	defer stopReading()
	screen := ""
	for _, observation := range observations {
		answered, isSettled := screenOf(readingContext, place, observation)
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
	return context.WithDeadline(ctx, callEnds.Add(-screenReadingStopsBeforeTheCallEnds))
}

func screenOf(ctx context.Context, place commandPlace, observation commandline.Call) (string, bool) {
	step, errorValue := readThrough(ctx, place, observation)
	if errorValue != nil {
		return screenAskedWith(observation) + screenNotReadPrefix + errorValue.Error(), true
	}
	if step.answer.Refusal != "" {
		return screenAskedWith(observation) + screenNotReadPrefix + step.answer.Refusal, true
	}
	if step.failure() != "" {
		return screenAskedWith(step.call) + step.text(), false
	}
	rememberWhatItShowed(place, step)
	return screenAskedWith(step.call) + step.text(), true
}

func screenAskedWith(observation commandline.Call) string {
	asked, _ := json.Marshal(observation.Line)
	return "the screen after the last act, read with " + string(asked) + ":\n"
}

func (run commandRun) output() string {
	blocks := []string{}
	for index, step := range run.steps {
		blocks = append(blocks, run.headingOf(index, step)+step.text())
	}
	if run.failure != "" {
		blocks[len(blocks)-1] = run.headingOf(len(run.steps)-1, run.steps[len(run.steps)-1]) + run.failure
	}
	if stopped := run.stoppedNote(); stopped != "" {
		blocks = append(blocks, stopped)
	}
	if run.screen != "" {
		blocks = append(blocks, run.screen)
	}
	return strings.Join(blocks, "\n\n")
}

func (run commandRun) headingOf(index int, step commandStep) string {
	if run.planned == 1 {
		return ""
	}
	line, _ := json.Marshal(step.call.Line)
	return fmt.Sprintf("[%d of %d] %s\n", index+1, run.planned, line)
}

func (run commandRun) report(interruption string) string {
	if interruption == "" {
		return run.output()
	}
	if len(run.steps) == 0 {
		return interruption
	}
	return run.output() + "\n\nThen the call could not go on: " + interruption
}

func (run commandRun) stoppedNote() string {
	if run.unrunCount() == 0 || run.isHeld {
		return ""
	}
	stoppedAt := len(run.steps)
	if run.interruption != nil {
		stoppedAt++
	}
	return fmt.Sprintf("The call stopped at command %d of %d, so the %d after it did not run.", stoppedAt, run.planned, run.planned-stoppedAt)
}

func (run commandRun) unrunCount() int {
	return run.planned - len(run.steps)
}

func (run commandRun) attachments(provider string, capturedAt time.Time) []workspaceImageAttachment {
	attachments := []workspaceImageAttachment{}
	for _, step := range run.steps {
		if len(step.picture) == 0 {
			continue
		}
		attachments = append(attachments, workspaceImageAttachment{
			Filename:      fmt.Sprintf("%s-%s-%d.%s", provider, capturedAt.UTC().Format("20060102T150405Z"), len(attachments)+1, strings.TrimPrefix(step.pictureType, "image/")),
			ContentType:   step.pictureType,
			SizeBytes:     int64(len(step.picture)),
			ContentBase64: base64.StdEncoding.EncodeToString(step.picture),
		})
	}
	return attachments
}

type interruptionExplainer func(error) (message string, isExplained bool)

func interruptionAsItSays(errorValue error) (string, bool) {
	return errorValue.Error(), true
}

func commandLinesResponse(toolName string, provider string, run commandRun, explain interruptionExplainer) (capabilities.ToolInvokeResponse, error) {
	if run.interruption != nil {
		return interruptedResponse(toolName, provider, run, explain)
	}
	output := run.output()
	if run.failure != "" {
		return commandFailedResponse(toolName, provider, output), nil
	}
	document, errorValue := json.Marshal(commandLinesResult{Output: output, Attachments: run.attachments(provider, time.Now())})
	if errorValue != nil {
		return capabilities.ToolInvokeResponse{}, errorValue
	}
	return capabilitySuccessResponseFrom(toolName, "ok", document, capabilityResponseOrigin{
		Provider:        provider,
		SelectedBackend: capabilities.LLMBackendDevice,
		Content:         output,
	})
}

func interruptedResponse(toolName string, provider string, run commandRun, explain interruptionExplainer) (capabilities.ToolInvokeResponse, error) {
	message, isExplained := explain(run.interruption)
	if !isExplained && len(run.steps) == 0 {
		return capabilities.ToolInvokeResponse{}, run.interruption
	}
	return commandFailedResponse(toolName, provider, run.report(message)), nil
}

func commandFailedResponse(toolName string, provider string, message string) capabilities.ToolInvokeResponse {
	return capabilities.ToolInvokeResponse{
		Provider:        provider,
		SelectedBackend: capabilities.LLMBackendDevice,
		ToolName:        toolName,
		Outcome:         capabilities.ToolOutcomeFailed,
		Status:          "error",
		Content:         message,
		IsError:         true,
	}
}

func commandLinesRefusal(errorValue error, actToolName string) string {
	if errors.Is(errorValue, commandline.ErrChangesWhatItRunsOn) {
		return errorValue.Error() + "; call " + actToolName + " with the same commands"
	}
	return errorValue.Error()
}

func decodeCommandLinesInput(input json.RawMessage) (commandLinesInput, error) {
	var decoded commandLinesInput
	if errorValue := json.Unmarshal(input, &decoded); errorValue != nil {
		return commandLinesInput{}, errors.New("the tool input is not valid json: " + errorValue.Error())
	}
	return decoded, nil
}
