package capabilityd

import (
	"context"
	"net/http"
	"slices"
	"strings"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/commandline"
)

const (
	windowSnapshotEnvelope = `{"version":"2.6","ok":true,"command":"snapshot","data":{"app":"TextEdit","complete":true,"ref_count":1,"snapshot_id":"s8f3k2p9","tree":{"role":"window","children":[{"ref_id":"@s8f3k2p9:e4","role":"button","name":"New Document"}]},"window":{"id":"w-14363","title":"Open"}}}`
	laterSnapshotEnvelope  = `{"version":"2.6","ok":true,"command":"snapshot","data":{"app":"TextEdit","complete":true,"ref_count":1,"snapshot_id":"s3ev5ejd","tree":{"role":"window","children":[{"ref_id":"@s3ev5ejd:e1","role":"textfield"}]},"window":{"id":"w-14401","title":"Untitled"}}}`
	clickedEnvelope        = `{"version":"2.6","ok":true,"command":"click","data":{"action":"click","disposition":{"delivery":"delivered_unverified","retry":"unsafe"},"steps":[{"label":"AXPress","mechanism":"semantic_api","outcome":"succeeded"}]}}`
	launchedEnvelope       = `{"version":"2.6","ok":true,"command":"launch","data":{"app":"TextEdit","pid":53908,"window":{"accessible":true,"app_name":"TextEdit","id":"w-14363","title":"Open","visible":true}}}`
)

func answeredPerCommand(answers map[string]commandline.Answer) func(postedDesktopWork) (int, string) {
	return func(posted postedDesktopWork) (int, string) {
		return answeredByTheDesktop(answers[posted.Work.Arguments[0]])(posted)
	}
}

func TestALaunchAnswersWithTheWindowItOpened(t *testing.T) {
	service, relay := serviceWithARelay(t, answeredPerCommand(map[string]commandline.Answer{
		"launch":   {Output: launchedEnvelope},
		"snapshot": {Output: windowSnapshotEnvelope},
	}))

	response, errorValue := service.invokeDesktopTool(context.Background(), desktopCall(desktopActToolName, "sample@example.com", `{"commands":[["launch","TextEdit"]]}`))

	if errorValue != nil || response.IsError {
		t.Fatalf("answered %+v, %v", response, errorValue)
	}
	asked := []string{"snapshot", "--window-id", "w-14363", "--compact"}
	if len(relay.posted) != 2 || !slices.Equal(relay.posted[1].Work.Arguments, asked) || relay.posted[1].DesktopOwner != "sample@example.com" {
		t.Fatalf("the desktop was asked %+v", relay.posted)
	}
	want := asTheModelReads(launchedEnvelope) + "\n\n" + `the screen after the last act, read with ["snapshot","--window-id","w-14363","--compact"]:` + "\n" + asTheModelReads(windowSnapshotEnvelope)
	if response.Content != want {
		t.Fatalf("the model reads %q", response.Content)
	}
	if result := desktopResultIn(t, response.Result); result.Output != want {
		t.Fatalf("the result is %+v", result)
	}
	descriptor, _ := capabilityToolDescriptorFor(desktopActToolName)
	if errorValue := validateContractedCapabilityResponse(descriptor, response, "", ""); errorValue != nil {
		t.Fatalf("the answer breaks its contract: %v", errorValue)
	}
}

func TestAnActOnARefAnswersWithTheWindowThatRefWasReadFromAndItsNewRefsWorkTheSameWay(t *testing.T) {
	snapshots := []string{windowSnapshotEnvelope, laterSnapshotEnvelope, laterSnapshotEnvelope}
	service, relay := serviceWithARelay(t, func(posted postedDesktopWork) (int, string) {
		answer := commandline.Answer{Output: clickedEnvelope}
		if posted.Work.Arguments[0] == "snapshot" {
			answer, snapshots = commandline.Answer{Output: snapshots[0]}, snapshots[1:]
		}
		return answeredByTheDesktop(answer)(posted)
	})
	service.observedWindows = &commandline.ObservedWindows{}

	for _, input := range []string{
		`{"commands":[["snapshot","--app","TextEdit"]]}`,
		`{"commands":[["click","@s8f3k2p9:e4"]]}`,
		`{"commands":[["click","@s3ev5ejd:e1"]]}`,
	} {
		if response, errorValue := service.invokeDesktopTool(context.Background(), desktopCall(desktopActToolName, "sample@example.com", input)); errorValue != nil || response.IsError {
			t.Fatalf("%s was answered %+v, %v", input, response, errorValue)
		}
	}

	asked := [][]string{
		{"snapshot", "--app", "TextEdit", "--compact"},
		{"click", "@s8f3k2p9:e4"},
		{"snapshot", "--window-id", "w-14363", "--compact"},
		{"click", "@s3ev5ejd:e1"},
		{"snapshot", "--window-id", "w-14401", "--compact"},
	}
	if len(relay.posted) != len(asked) {
		t.Fatalf("the desktop was asked %+v", relay.posted)
	}
	for index, want := range asked {
		if !slices.Equal(relay.posted[index].Work.Arguments, want) {
			t.Errorf("call %d asked %v", index, relay.posted[index].Work.Arguments)
		}
	}
}

func TestAnActThatReplacedItsWindowAnswersWithTheWindowItsAppShowsNow(t *testing.T) {
	windowGone := `{"version":"2.6","ok":false,"command":"snapshot","error":{"code":"WINDOW_NOT_FOUND","message":"no matching window"}}`
	service, relay := serviceWithARelay(t, func(posted postedDesktopWork) (int, string) {
		answer := commandline.Answer{Output: launchedEnvelope}
		if posted.Work.Arguments[0] == "snapshot" {
			answer = commandline.Answer{Output: windowGone}
		}
		if slices.Contains(posted.Work.Arguments, "--app") {
			answer = commandline.Answer{Output: laterSnapshotEnvelope}
		}
		return answeredByTheDesktop(answer)(posted)
	})

	response, errorValue := service.invokeDesktopTool(context.Background(), desktopCall(desktopActToolName, "sample@example.com", `{"commands":[["launch","TextEdit"]]}`))

	want := asTheModelReads(launchedEnvelope) + "\n\n" + `the screen after the last act, read with ["snapshot","--app","TextEdit","--compact"]:` + "\n" + asTheModelReads(laterSnapshotEnvelope)
	if errorValue != nil || response.IsError || response.Content != want {
		t.Fatalf("answered %+v, %v", response, errorValue)
	}
	if len(relay.posted) != 3 || !slices.Equal(relay.posted[1].Work.Arguments, []string{"snapshot", "--window-id", "w-14363", "--compact"}) {
		t.Fatalf("the desktop was asked %+v", relay.posted)
	}
}

func TestAWindowOneRequesterReadIsNotTheScreenAfterAnothersAct(t *testing.T) {
	service, relay := serviceWithARelay(t, answeredPerCommand(map[string]commandline.Answer{
		"click":    {Output: clickedEnvelope},
		"snapshot": {Output: windowSnapshotEnvelope},
	}))
	service.observedWindows = &commandline.ObservedWindows{}

	service.invokeDesktopTool(context.Background(), desktopCall(desktopReadToolName, "sample@example.com", `{"commands":[["snapshot","--app","TextEdit"]]}`))
	response, errorValue := service.invokeDesktopTool(context.Background(), desktopCall(desktopActToolName, "other@example.com", `{"commands":[["click","@s8f3k2p9:e4"]]}`))

	if errorValue != nil || response.IsError || response.Content != asTheModelReads(clickedEnvelope) || len(relay.posted) != 2 {
		t.Fatalf("answered %+v, %v after %d calls", response, errorValue, len(relay.posted))
	}
}

func TestNoScreenIsReadAfterAnActThatDeliveredNothingOrACommandThatOnlyReads(t *testing.T) {
	alreadyChecked := `{"version":"2.6","ok":true,"command":"check","data":{"action":"check","disposition":{"delivery":"not_delivered","retry":"safe"}}}`
	for input, answer := range map[string]string{
		`{"commands":[["check","@s8f3k2p9:e4","--app","TextEdit"]]}`: alreadyChecked,
		`{"commands":[["list-windows","--app","TextEdit"]]}`:         `{"version":"2.6","ok":true,"command":"list-windows","data":[{"id":"w-1","app_name":"TextEdit"}]}`,
		`{"commands":[["clipboard-set"]],"text":"copied"}`:           `{"version":"2.6","ok":true,"command":"clipboard-set","data":{"written":true}}`,
	} {
		service, relay := serviceWithARelay(t, answeredByTheDesktop(commandline.Answer{Output: answer}))

		response, errorValue := service.invokeDesktopTool(context.Background(), desktopCall(desktopActToolName, "sample@example.com", input))

		if errorValue != nil || response.IsError || response.Content != asTheModelReads(answer) || len(relay.posted) != 1 {
			t.Errorf("%s was answered %+v, %v after %d calls", input, response, errorValue, len(relay.posted))
		}
	}
}

func TestAnActStandsWhenTheScreenAfterItCouldNotBeReadAndSaysWhy(t *testing.T) {
	asked := `the screen after the last act, read with ["snapshot","--window-id","w-14363","--compact"]:` + "\n"
	windowGone := `{"version":"2.6","ok":false,"command":"snapshot","error":{"code":"WINDOW_NOT_FOUND","message":"no matching window"}}`
	for name, example := range map[string]struct {
		answer func(postedDesktopWork) (int, string)
		want   string
	}{
		"the computer refused": {answeredPerCommand(map[string]commandline.Answer{"launch": {Output: launchedEnvelope}, "snapshot": {Refusal: "agent-desktop ran longer than 110 seconds and was stopped"}}), asked + "it was not read: agent-desktop ran longer than 110 seconds and was stopped"},
		"the program failed":   {answeredPerCommand(map[string]commandline.Answer{"launch": {Output: launchedEnvelope}, "snapshot": {Output: windowGone}}), `the screen after the last act, read with ["snapshot","--app","TextEdit","--compact"]:` + "\n" + asTheModelReads(windowGone) + "\n\n" + commandline.Programs[desktopProgram].Observation.Windowless},
		"no computer took it": {func(posted postedDesktopWork) (int, string) {
			if posted.Work.Arguments[0] == "snapshot" {
				return answeredByTheGateway(http.StatusServiceUnavailable, `{"error":"this person has no desktop connected"}`)(posted)
			}
			return answeredByTheDesktop(commandline.Answer{Output: launchedEnvelope})(posted)
		}, asked + "it was not read: " + errNoDesktopTookTheWork.Error() + ": this person has no desktop connected"},
	} {
		service, _ := serviceWithARelay(t, example.answer)

		response, errorValue := service.invokeDesktopTool(context.Background(), desktopCall(desktopActToolName, "sample@example.com", `{"commands":[["launch","TextEdit"]]}`))

		if errorValue != nil || response.IsError || response.Content != asTheModelReads(launchedEnvelope)+"\n\n"+example.want {
			t.Errorf("%s: answered %+v, %v", name, response, errorValue)
		}
	}
}

func TestAnActStandsWhenItsCallIsCancelledBeforeTheScreenIsRead(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	callReturned := make(chan struct{})
	service, relay := serviceWithARelay(t, func(posted postedDesktopWork) (int, string) {
		if posted.Work.Arguments[0] == "snapshot" {
			cancel()
			<-callReturned
		}
		return answeredByTheDesktop(commandline.Answer{Output: launchedEnvelope})(posted)
	})

	response, errorValue := service.invokeDesktopTool(ctx, desktopCall(desktopActToolName, "sample@example.com", `{"commands":[["launch","TextEdit"]]}`))
	close(callReturned)

	if errorValue != nil || response.IsError || !strings.HasPrefix(response.Content, asTheModelReads(launchedEnvelope)+"\n\n") || !strings.Contains(response.Content, "it was not read: ") || !strings.Contains(response.Content, context.Canceled.Error()) {
		t.Fatalf("answered %+v, %v", response, errorValue)
	}
	if len(relay.posted) != 2 {
		t.Fatalf("the relay was asked %d times", len(relay.posted))
	}
}

func TestAnActStandsWhenTooLittleOfItsCallIsLeftToReadTheScreen(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), commandline.ScreenReadingStopsBeforeTheCallEnds/2)
	defer cancel()
	service, relay := serviceWithARelay(t, answeredByTheDesktop(commandline.Answer{Output: launchedEnvelope}))

	response, errorValue := service.invokeDesktopTool(ctx, desktopCall(desktopActToolName, "sample@example.com", `{"commands":[["launch","TextEdit"]]}`))

	if errorValue != nil || response.IsError || !strings.HasPrefix(response.Content, asTheModelReads(launchedEnvelope)+"\n\n") || !strings.Contains(response.Content, "it was not read: ") || !strings.Contains(response.Content, context.DeadlineExceeded.Error()) {
		t.Fatalf("answered %+v, %v", response, errorValue)
	}
	if len(relay.posted) != 1 {
		t.Fatalf("the relay was asked %d times", len(relay.posted))
	}
}

func TestTheScreenAfterAnActIsShallowerToo(t *testing.T) {
	lengthAtDepth := map[string]int{"": 40000, "3": 900}
	service, _ := serviceWithARelay(t, func(posted postedDesktopWork) (int, string) {
		if posted.Work.Arguments[0] == "launch" {
			return answeredByTheDesktop(commandline.Answer{Output: launchedEnvelope})(posted)
		}
		return answeredByTheDesktop(commandline.Answer{Output: snapshotOf(lengthAtDepth[depthAsked(posted)])})(posted)
	})

	response, errorValue := service.invokeDesktopTool(context.Background(), desktopCall(desktopActToolName, "sample@example.com", `{"commands":[["launch","Slack"]]}`))

	screen := asTheModelReads(launchedEnvelope) + "\n\n" + `the screen after the last act, read with ["snapshot","--window-id","w-14363","--skeleton","--compact","--max-depth","3"]:` + "\n" + asTheModelReads(snapshotOf(900)) + "\n\n"
	note, isNoted := strings.CutPrefix(response.Content, screen)
	if errorValue != nil || response.IsError || !isNoted || !strings.Contains(note, "stops 3 levels down") || commandline.IsTooLong(response.Content) {
		t.Fatalf("answered %+v, %v", response, errorValue)
	}
}
