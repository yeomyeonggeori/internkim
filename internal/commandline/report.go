package commandline

import (
	"encoding/json"
	"fmt"
	"strings"
)

func (run Run) Output() string {
	blocks := []string{}
	for index, step := range run.Steps {
		blocks = append(blocks, run.headingOf(index, step)+step.Text())
	}
	if run.Failure != "" {
		blocks[len(blocks)-1] = run.headingOf(len(run.Steps)-1, run.Steps[len(run.Steps)-1]) + run.Failure
	}
	if stopped := run.stoppedNote(); stopped != "" {
		blocks = append(blocks, stopped)
	}
	if run.Screen != "" {
		blocks = append(blocks, run.Screen)
	}
	return strings.Join(blocks, "\n\n")
}

func (run Run) headingOf(index int, step Step) string {
	if run.Planned == 1 {
		return ""
	}
	line, _ := json.Marshal(step.Call.Line)
	return fmt.Sprintf("[%d of %d] %s\n", index+1, run.Planned, line)
}

func (run Run) Report(interruption string) string {
	if interruption == "" {
		return run.Output()
	}
	if len(run.Steps) == 0 {
		return interruption
	}
	return run.Output() + "\n\nThen the call could not go on: " + interruption
}

func (run Run) stoppedNote() string {
	if run.UnrunCount() == 0 || run.IsHeld {
		return ""
	}
	stoppedAt := len(run.Steps)
	if run.Interruption != nil {
		stoppedAt++
	}
	return fmt.Sprintf("The call stopped at command %d of %d, so the %d after it did not run.", stoppedAt, run.Planned, run.Planned-stoppedAt)
}

func (run Run) UnrunCount() int {
	return run.Planned - len(run.Steps)
}
