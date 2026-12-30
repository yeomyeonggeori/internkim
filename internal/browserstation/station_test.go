package browserstation

import (
	"cmp"
	"context"
	"slices"
	"strings"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/browser"
	"github.com/yeomyeonggeori/internkim/internal/commandline"
)

const succeeded = `{"success":true,"data":{"snapshot":"- button \"Send\" [ref=e7]"},"error":null}`

type recordedRunner struct {
	ran    [][]string
	answer func(arguments []string) string
	frames string
}

func (runner *recordedRunner) Run(_ context.Context, _ string, arguments []string, _ []string) ([]byte, error) {
	command := slices.Clone(arguments[6:])
	if slices.Contains(command, framesOfThePageScript) {
		return []byte(cmp.Or(runner.frames, `{"success":true,"data":{"result":{}}}`)), nil
	}
	runner.ran = append(runner.ran, command)
	if runner.answer == nil {
		return []byte(succeeded), nil
	}
	return []byte(runner.answer(command)), nil
}

func stationOf(runner *recordedRunner) Station {
	return Station{Runtime: browser.AgentBrowserRuntime{CDPURL: "http://127.0.0.1:9230", SessionName: "test", Runner: runner}, Desk: newDesk(), Choosers: noFileChoosers{}}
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

func TestASnapshotNamesTheFramesItLeavesOutAndHowToReadThem(t *testing.T) {
	runner := &recordedRunner{frames: `{"success":true,"data":{"result":{"isInsideAFrame":true,"leftOut":[{"selector":"#sign-in","address":"https://portal.example.com/sign-in"}]}}}`}

	answer := stationOf(runner).Answer(context.Background(), Request{Kind: commandline.KindRead, Commands: [][]string{{"snapshot"}}})

	note := answer.Run.Steps[0].Note
	for _, said := range []string{`["frame", "main"]`, `["frame","#sign-in"]`, "https://portal.example.com/sign-in"} {
		if !strings.Contains(note, said) {
			t.Fatalf("the snapshot says %q and not %q", note, said)
		}
	}
}
