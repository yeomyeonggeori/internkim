package browserstation

import (
	"context"
	"errors"
	"reflect"
	"slices"
	"sync"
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

type fakeGuard struct {
	mutex  sync.Mutex
	held   []browser.HeldRequest
	resent []browser.WithheldRequest
	refuse error
}

func (guard *fakeGuard) hold(request browser.HeldRequest) {
	guard.mutex.Lock()
	defer guard.mutex.Unlock()
	guard.held = append(guard.held, request)
}

func (*fakeGuard) IsGuarding(context.Context, string) bool { return true }

func (*fakeGuard) Settle(context.Context) {}

func (guard *fakeGuard) TakeWithheld() browser.GuardedRequests {
	guard.mutex.Lock()
	defer guard.mutex.Unlock()
	taken := guard.held
	guard.held = nil
	return browser.GuardedRequests{Held: taken}
}

func (guard *fakeGuard) Resend(_ context.Context, request browser.WithheldRequest, _ string, navigate func() error) error {
	if guard.refuse != nil {
		return guard.refuse
	}
	guard.resent = append(guard.resent, request)
	return navigate()
}

func (*fakeGuard) HandOver() {}

func (*fakeGuard) TakeBack() {}

func (*fakeGuard) CookieJarDigest(context.Context, string) (string, error) { return "", nil }

func (*fakeGuard) Close() {}

var transfer = browser.HeldRequest{Request: browser.WithheldRequest{Method: "POST", URL: "https://bank.example/transfer"}, Body: "to=box"}

func stationOf(runner *recordedRunner, guard *fakeGuard) Station {
	return Station{Runtime: browser.AgentBrowserRuntime{CDPURL: "http://127.0.0.1:9230", SessionName: "test", Runner: runner}, Guard: guard}
}

func TestAStationRunsEachLineAndAnswersEveryStep(t *testing.T) {
	runner := &recordedRunner{}

	answer := stationOf(runner, &fakeGuard{}).Answer(context.Background(), Request{Kind: commandline.KindAct, Commands: [][]string{{"open", "https://example.com"}, {"click", "@e7"}}})

	want := [][]string{{"open", "https://example.com", "--json"}, {"click", "@e7", "--json"}, {"snapshot", "-i", "--json"}}
	if !slices.EqualFunc(runner.ran, want, slices.Equal) {
		t.Fatalf("ran %v", runner.ran)
	}
	if answer.Run.Planned != 2 || len(answer.Run.Steps) != 2 || answer.Run.Screen == "" || len(answer.Withheld) != 0 {
		t.Fatalf("answered %+v", answer)
	}
}

func TestAnActWhosePageSendsAWriteStopsTheCallAndAnswersWhatWasHeld(t *testing.T) {
	guard := &fakeGuard{}
	runner := &recordedRunner{answer: func(command []string) string {
		if command[0] == "click" {
			guard.hold(transfer)
		}
		return succeeded
	}}

	answer := stationOf(runner, guard).Answer(context.Background(), Request{Kind: commandline.KindAct, Commands: [][]string{{"click", "@e2"}, {"fill", "@e3", "b"}}})

	if !answer.Run.IsHeld || len(answer.Run.Steps) != 1 || !reflect.DeepEqual(answer.Withheld, []browser.HeldRequest{transfer}) || len(runner.ran) != 1 {
		t.Fatalf("answered %+v after running %v", answer, runner.ran)
	}
}

func TestARequestHeldSinceTheLastCallIsAnsweredBeforeAnythingRuns(t *testing.T) {
	guard := &fakeGuard{held: []browser.HeldRequest{transfer}}
	runner := &recordedRunner{}

	answer := stationOf(runner, guard).Answer(context.Background(), Request{Kind: commandline.KindRead, Commands: [][]string{{"snapshot"}}})

	if len(runner.ran) != 0 || answer.Run.Planned != 0 || !reflect.DeepEqual(answer.Withheld, []browser.HeldRequest{transfer}) {
		t.Fatalf("answered %+v after running %v", answer, runner.ran)
	}
}

func TestAnApprovedRequestIsSentAndTheCommandsAfterItRun(t *testing.T) {
	guard := &fakeGuard{}
	runner := &recordedRunner{}
	request := Request{Kind: commandline.KindAct, Commands: [][]string{{"click", "@e2"}, {"snapshot"}}, ResumeAt: 1, Resend: []browser.HeldRequest{transfer}}

	answer := stationOf(runner, guard).Answer(context.Background(), request)

	want := [][]string{{"open", "https://bank.example/transfer", "--json"}, {"snapshot", "-i", "--json"}}
	if !slices.EqualFunc(runner.ran, want, slices.Equal) || !reflect.DeepEqual(answer.Sent, []browser.WithheldRequest{transfer.Request}) || answer.Run.Planned != 1 {
		t.Fatalf("answered %+v after running %v", answer, runner.ran)
	}
}

func TestARequestTheBrowserDoesNotSendAgainStopsTheCall(t *testing.T) {
	guard := &fakeGuard{refuse: errors.New("the browser never made the request again")}
	runner := &recordedRunner{}

	answer := stationOf(runner, guard).Answer(context.Background(), Request{Kind: commandline.KindAct, Commands: [][]string{{"click", "@e2"}}, ResumeAt: 1, Resend: []browser.HeldRequest{transfer}})

	if answer.Unsent == nil || !reflect.DeepEqual(answer.Unsent.Request, transfer.Request) || len(answer.Sent) != 0 || len(runner.ran) != 0 {
		t.Fatalf("answered %+v after running %v", answer, runner.ran)
	}
}

func TestARefusedLineRunsNothingAndSaysWhetherItIsAnAct(t *testing.T) {
	runner := &recordedRunner{}

	answer := stationOf(runner, &fakeGuard{}).Answer(context.Background(), Request{Kind: commandline.KindRead, Commands: [][]string{{"snapshot"}, {"click", "@e1"}}})

	if answer.Refusal == "" || !answer.ChangesWhatItRunsOn || len(runner.ran) != 0 {
		t.Fatalf("answered %+v after running %v", answer, runner.ran)
	}
}
