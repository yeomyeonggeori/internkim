package desktopstation

import (
	"context"
	"encoding/json"
	"regexp"
	"slices"
	"strconv"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/commandline"
)

const (
	longestBatch              = time.Minute
	batchEndsBeforeItsCall    = time.Second
	batchStoppedBeforeThisAct = "agent-desktop ended the batch before it reached this command"
)

var (
	actsOnARefAlone = []string{"click", "focus", "clear", "toggle", "check", "uncheck", "expand", "collapse"}
	qualifiedRef    = regexp.MustCompile(`^@s[0-9a-z]+:e[0-9]+$`)
)

type batchEntry struct {
	Command   string         `json:"command"`
	Arguments batchArguments `json:"args"`
}

type batchArguments struct {
	RefID string `json:"ref_id"`
}

func (hands hands) RunsTogether(call commandline.Call) bool {
	return len(call.Arguments) == 2 && call.Text == "" && slices.Contains(actsOnARefAlone, call.Arguments[0]) && qualifiedRef.MatchString(call.Arguments[1])
}

func (hands hands) RunTogether(ctx context.Context, calls []commandline.Call) []commandline.Step {
	batch := hands.answerTo(ctx, batchLineOf(ctx, calls), "")
	results := batchResultsIn(batch.Output)
	if len(results) == 0 {
		return []commandline.Step{{Call: calls[0], Answer: batch}}
	}
	steps := make([]commandline.Step, 0, len(calls))
	for index, result := range results {
		steps = append(steps, hands.stepOf(ctx, calls[index], commandline.Answer{Output: string(result)}))
	}
	if len(steps) < len(calls) && steps[len(steps)-1].Failure() == "" {
		steps = append(steps, commandline.Step{Call: calls[len(steps)], Answer: commandline.Answer{Refusal: batchStoppedBeforeThisAct}})
	}
	return steps
}

func batchLineOf(ctx context.Context, calls []commandline.Call) []string {
	entries := make([]batchEntry, 0, len(calls))
	for _, call := range calls {
		entries = append(entries, batchEntry{Command: call.Arguments[0], Arguments: batchArguments{RefID: call.Arguments[1]}})
	}
	written, _ := json.Marshal(entries)
	return []string{"batch", "--stop-on-error", "--timeout-ms", strconv.FormatInt(batchLimit(ctx).Milliseconds(), 10), string(written)}
}

func batchLimit(ctx context.Context) time.Duration {
	callEnds, isLimited := ctx.Deadline()
	if !isLimited {
		return longestBatch
	}
	return max(time.Until(callEnds)-batchEndsBeforeItsCall, time.Millisecond)
}

func batchResultsIn(output string) []json.RawMessage {
	var envelope struct {
		Data struct {
			Results []json.RawMessage `json:"results"`
		} `json:"data"`
	}
	if errorValue := json.Unmarshal([]byte(output), &envelope); errorValue != nil {
		return nil
	}
	return envelope.Data.Results
}
