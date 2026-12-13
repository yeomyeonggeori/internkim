package browserstation

import (
	"context"
	"slices"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/browser"
	"github.com/yeomyeonggeori/internkim/internal/commandline"
)

const succeeded = `{"success":true,"data":{"snapshot":"- button \"Send\" [ref=e7]"},"error":null}`

type recordedRunner struct {
	ran    [][]string
	answer func(arguments []string) string
}

func (runner *recordedRunner) Run(_ context.Context, _ string, arguments []string) ([]byte, error) {
	command := slices.Clone(arguments[6:])
	runner.ran = append(runner.ran, command)
	if runner.answer == nil {
		return []byte(succeeded), nil
	}
	return []byte(runner.answer(command)), nil
}

func stationOf(runner *recordedRunner) Station {
	return Station{Runtime: browser.AgentBrowserRuntime{CDPURL: "http://127.0.0.1:9230", SessionName: "test", Runner: runner}}
}

func TestAStationRunsEachLineAndAnswersEveryStep(t *testing.T) {
	runner := &recordedRunner{}

	answer := stationOf(runner).Answer(context.Background(), Request{Kind: commandline.KindAct, Commands: [][]string{{"open", "https://example.com"}, {"click", "@e7"}}})

	want := [][]string{{"open", "https://example.com", "--json"}, {"click", "@e7", "--json"}, {"snapshot", "-i", "--json"}}
	if !slices.EqualFunc(runner.ran, want, slices.Equal) {
		t.Fatalf("ran %v", runner.ran)
	}
	if answer.Run.Planned != 2 || len(answer.Run.Steps) != 2 || answer.Run.Screen == "" {
		t.Fatalf("answered %+v", answer)
	}
}

func TestARefusedLineRunsNothingAndSaysWhetherItIsAnAct(t *testing.T) {
	runner := &recordedRunner{}

	answer := stationOf(runner).Answer(context.Background(), Request{Kind: commandline.KindRead, Commands: [][]string{{"snapshot"}, {"click", "@e1"}}})

	if answer.Refusal == "" || !answer.ChangesWhatItRunsOn || len(runner.ran) != 0 {
		t.Fatalf("answered %+v after running %v", answer, runner.ran)
	}
}
