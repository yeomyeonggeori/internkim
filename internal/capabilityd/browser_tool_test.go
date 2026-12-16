package capabilityd

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

const succeededEnvelope = `{"success":true,"data":{"lifecycle":{"launched":false,"settings":{"requested":"http://127.0.0.1:9230"}},"snapshot":"- button \"Send\" [ref=e7]"},"error":null}`

func browserCallFrom(requesterEmail string, input string) string {
	return `{"input":` + input + `,"context":{"requesterEmail":"` + requesterEmail + `"}}`
}

type commandLineRecorder struct {
	ran          [][]string
	environments [][]string
	answer       func(arguments []string) string
}

func (recorder *commandLineRecorder) run(_ context.Context, _ string, arguments []string, environment []string, _ []byte) ([]byte, error) {
	if asksWhichFramesTheSnapshotLeftOut(arguments) {
		return []byte(succeededEnvelope), nil
	}
	recorder.ran = append(recorder.ran, slices.Clone(arguments))
	recorder.environments = append(recorder.environments, slices.Clone(environment))
	if recorder.answer == nil {
		return []byte(succeededEnvelope), nil
	}
	return []byte(recorder.answer(arguments)), nil
}

func asksWhichFramesTheSnapshotLeftOut(arguments []string) bool {
	return slices.ContainsFunc(arguments, func(argument string) bool { return strings.Contains(argument, "isInsideAFrame") })
}

func (recorder *commandLineRecorder) commands() [][]string {
	commands := [][]string{}
	for _, arguments := range recorder.ran {
		commands = append(commands, arguments[6:])
	}
	return commands
}

func browserServiceRecordedBy(recorder *commandLineRecorder) Service {
	return Service{
		Configuration:  Configuration{AgentBrowserPath: "agent-browser-test"},
		DeviceBrowsers: fakeDeviceBrowsers(4, time.Now()),
		RunCommand:     recorder.run,
	}
}

func invokeBrowser(t *testing.T, service Service, toolName string, input string) capabilities.ToolInvokeResponse {
	t.Helper()
	response, errorValue := service.invokeCapabilityTool(context.Background(), toolName, strings.NewReader(browserCallFrom("kim@example.test", input)))
	if errorValue != nil {
		t.Fatalf("%s %s: %v", toolName, input, errorValue)
	}
	return response
}

func invokeBrowserIn(t *testing.T, service Service, conversationID string, toolName string, input string) capabilities.ToolInvokeResponse {
	t.Helper()
	response, errorValue := service.invokeCapabilityTool(context.Background(), toolName, strings.NewReader(`{"input":`+input+`,"context":{"requesterEmail":"kim@example.test","conversationID":"`+conversationID+`"}}`))
	if errorValue != nil {
		t.Fatalf("%s %s: %v", toolName, input, errorValue)
	}
	return response
}

func TestEachRequesterDrivesTheirOwnDeviceBrowser(t *testing.T) {
	recorder := &commandLineRecorder{}
	service := browserServiceRecordedBy(recorder)

	for _, requesterEmail := range []string{"kim@example.test", "lee@example.test"} {
		response, errorValue := service.invokeCapabilityTool(context.Background(), browserReadToolName, strings.NewReader(browserCallFrom(requesterEmail, `{"commands":[["snapshot"]]}`)))
		if errorValue != nil || response.Outcome != capabilities.ToolOutcomeSucceeded {
			t.Fatalf("snapshot for %s: response=%+v error=%v", requesterEmail, response, errorValue)
		}
	}

	first := strings.Join(recorder.ran[0], " ")
	second := strings.Join(recorder.ran[1], " ")
	if !strings.Contains(first, "--cdp http://127.0.0.1:9230") || !strings.Contains(second, "--cdp http://127.0.0.1:9231") {
		t.Fatalf("expected each requester on their own browser, got %q and %q", first, second)
	}
	if recorder.ran[0][1] == recorder.ran[1][1] {
		t.Fatalf("expected separate agent-browser sessions, got %q and %q", first, second)
	}
}

func TestTheDevtoolsTokenReachesAgentBrowserInItsEnvironmentAndNeverItsArguments(t *testing.T) {
	recorder := &commandLineRecorder{}
	service := browserServiceRecordedBy(recorder)

	invokeBrowser(t, service, browserReadToolName, `{"commands":[["snapshot"]]}`)

	token := service.DeviceBrowsers.Running()[0].Token
	if token == "" {
		t.Fatal("the device browser was given no DevTools token")
	}
	for index, arguments := range recorder.ran {
		if slices.ContainsFunc(arguments, func(argument string) bool { return strings.Contains(argument, token) }) {
			t.Fatalf("agent-browser was handed the token in its arguments: %q", arguments)
		}
		want := `AGENT_BROWSER_CDP_HEADERS={"Authorization":"Bearer ` + token + `"}`
		if !slices.Contains(recorder.environments[index], want) {
			t.Fatalf("agent-browser ran without %s in its environment: %q", want, recorder.environments[index])
		}
	}
}

func TestABusyDeviceTellsTheAgentTheBrowserIsTaken(t *testing.T) {
	browsers, launchStarted, finishLaunch := deviceBrowsersWhoseLaunchWaits(1)
	recorder := &commandLineRecorder{}
	service := browserServiceRecordedBy(recorder)
	service.Configuration.DeviceBrowserCapacity = 1
	service.DeviceBrowsers = browsers
	firstDone := make(chan error, 1)
	go func() {
		_, errorValue := service.invokeCapabilityTool(context.Background(), browserReadToolName, strings.NewReader(browserCallFrom("kim@example.test", `{"commands":[["snapshot"]]}`)))
		firstDone <- errorValue
	}()
	<-launchStarted

	response, errorValue := service.invokeCapabilityTool(context.Background(), browserReadToolName, strings.NewReader(browserCallFrom("lee@example.test", `{"commands":[["snapshot"]]}`)))
	finishLaunch()

	if errorValue != nil {
		t.Fatalf("expected a failed response, got error %v", errorValue)
	}
	if response.Outcome != capabilities.ToolOutcomeFailed || !strings.Contains(response.Content, "all 1 device browsers are in use") {
		t.Fatalf("response = %+v", response)
	}
	if errorValue := <-firstDone; errorValue != nil {
		t.Fatal(errorValue)
	}
}

func TestCommandsRunInOrderInTheRequestersSessionAndTheAnswerShowsThePageTheyLeft(t *testing.T) {
	recorder := &commandLineRecorder{}
	service := browserServiceRecordedBy(recorder)

	response := invokeBrowser(t, service, browserActToolName, `{"commands":[["open","https://example.com/form"],["fill","@e3","이샘플"],["click","@e7"]]}`)

	if response.Outcome != capabilities.ToolOutcomeSucceeded || response.Provider != browserProvider {
		t.Fatalf("response = %+v", response)
	}
	session := recorder.ran[0][1]
	if !strings.HasPrefix(session, "internkim-device-") || !slices.Equal(recorder.ran[0][:6], []string{"--session", session, "--cdp", "http://127.0.0.1:9230", "--session-name", session}) {
		t.Fatalf("the first command ran outside the requester's session: %v", recorder.ran[0])
	}
	want := [][]string{{"open", "https://example.com/form", "--json"}, {"fill", "@e3", "이샘플", "--json"}, {"click", "@e7", "--json"}, {"snapshot", "-i", "--json"}}
	if !slices.EqualFunc(recorder.commands(), want, slices.Equal) {
		t.Fatalf("ran %v", recorder.commands())
	}
	for _, shown := range []string{"[1 of 3] [\"open\",\"https://example.com/form\"]", "[3 of 3] [\"click\",\"@e7\"]", "the screen after the last act, read with [\"snapshot\",\"-i\"]"} {
		if !strings.Contains(response.Content, shown) {
			t.Fatalf("the answer does not show %s:\n%s", shown, response.Content)
		}
	}
}

func TestTheCallStopsAtTheFirstCommandThatFailsAndSaysWhatDidNotRun(t *testing.T) {
	recorder := &commandLineRecorder{answer: func(arguments []string) string {
		if slices.Contains(arguments, "@e9") {
			return `{"success":false,"data":null,"error":"Element @e9 not found"}`
		}
		return succeededEnvelope
	}}
	service := browserServiceRecordedBy(recorder)

	response := invokeBrowser(t, service, browserActToolName, `{"commands":[["fill","@e1","a"],["click","@e9"],["click","@e2"]]}`)

	if response.Outcome != capabilities.ToolOutcomeFailed {
		t.Fatalf("a call whose second command failed succeeded: %+v", response)
	}
	for _, said := range []string{"Element @e9 not found", "stopped at command 2 of 3, so the 1 after it did not run", "the screen after the last act"} {
		if !strings.Contains(response.Content, said) {
			t.Fatalf("the answer does not say %q:\n%s", said, response.Content)
		}
	}
	if slices.ContainsFunc(recorder.commands(), func(command []string) bool { return slices.Contains(command, "@e2") }) {
		t.Fatalf("a command after the failure ran: %v", recorder.commands())
	}
}

func TestACallEndingInItsOwnSnapshotIsNotReadAgain(t *testing.T) {
	recorder := &commandLineRecorder{}
	service := browserServiceRecordedBy(recorder)

	invokeBrowser(t, service, browserActToolName, `{"commands":[["click","@e7"],["snapshot"]]}`)

	if len(recorder.ran) != 2 {
		t.Fatalf("ran %v", recorder.commands())
	}
}

func TestNothingRunsWhenOneLineIsRefused(t *testing.T) {
	for _, example := range []struct {
		toolName string
		input    string
		said     string
	}{
		{browserReadToolName, `{"commands":[["snapshot"],["click","@e1"]]}`, "call browser_act with the same commands"},
		{browserReadToolName, `{"commands":[["screenshot","/etc/cron.d/job"]]}`, "takes only its options: a word such as"},
		{browserReadToolName, `{"commands":[["wait","--download","/root/.profile"]]}`, "\"--download\""},
		{browserReadToolName, `{"commands":[["wait","--fn","document.forms[0].submit() || true"]]}`, "call browser_act with the same commands"},
		{browserActToolName, `{"commands":[["snapshot"],["batch","click @e1"]]}`, "command line 2 of 2"},
		{browserActToolName, `{"commands":[["open","https://example.com","--cdp","9222"]]}`, "\"--cdp\""},
	} {
		recorder := &commandLineRecorder{}
		response := invokeBrowser(t, browserServiceRecordedBy(recorder), example.toolName, example.input)
		if response.Outcome != capabilities.ToolOutcomeFailed || !strings.Contains(response.Content, example.said) || len(recorder.ran) != 0 {
			t.Errorf("%s %s answered %q after running %v", example.toolName, example.input, response.Content, recorder.ran)
		}
	}
}

func TestAScreenshotComesBackAttachedAsTheKindOfPictureItIsAndItsFileIsGone(t *testing.T) {
	for _, example := range []struct {
		commands    string
		picture     string
		contentType string
		extension   string
	}{
		{`{"commands":[["screenshot","--full"]]}`, "\x89PNG\r\n\x1a\npng-bytes", "image/png", ".png"},
		{`{"commands":[["screenshot","--screenshot-format","jpeg","--screenshot-quality","80"]]}`, "\xff\xd8\xff\xe0jpeg-bytes", "image/jpeg", ".jpeg"},
	} {
		picturePath := filepath.Join(t.TempDir(), "screenshot")
		recorder := &commandLineRecorder{answer: func(arguments []string) string {
			_ = os.WriteFile(picturePath, []byte(example.picture), 0o600)
			return `{"success":true,"data":{"path":"` + picturePath + `"},"error":null}`
		}}

		response := invokeBrowser(t, browserServiceRecordedBy(recorder), browserReadToolName, example.commands)

		var result commandLinesResult
		if errorValue := json.Unmarshal(response.Result, &result); errorValue != nil || len(result.Attachments) != 1 {
			t.Fatalf("%s: expected one attachment, got %s (%v)", example.commands, response.Result, errorValue)
		}
		attached := result.Attachments[0]
		picture, _ := base64.StdEncoding.DecodeString(attached.ContentBase64)
		if string(picture) != example.picture || attached.ContentType != example.contentType || !strings.HasSuffix(attached.Filename, example.extension) {
			t.Fatalf("%s: attached %s as %s", example.commands, attached.Filename, attached.ContentType)
		}
		if _, errorValue := os.Stat(picturePath); !os.IsNotExist(errorValue) {
			t.Fatalf("the saved picture was left on the company computer: %v", errorValue)
		}
	}
}

func TestAPathAnotherCommandAnswersIsNeitherAttachedNorRemoved(t *testing.T) {
	pagePath := filepath.Join(t.TempDir(), "kept.png")
	if errorValue := os.WriteFile(pagePath, []byte("\x89PNG\r\n\x1a\nkept"), 0o600); errorValue != nil {
		t.Fatal(errorValue)
	}
	recorder := &commandLineRecorder{answer: func(arguments []string) string {
		return `{"success":true,"data":{"path":"` + pagePath + `"},"error":null}`
	}}

	response := invokeBrowser(t, browserServiceRecordedBy(recorder), browserReadToolName, `{"commands":[["get","attribute","#logo","src"]]}`)

	var result commandLinesResult
	if errorValue := json.Unmarshal(response.Result, &result); errorValue != nil || len(result.Attachments) != 0 {
		t.Fatalf("a get answering a path was attached: %s (%v)", response.Result, errorValue)
	}
	if _, errorValue := os.Stat(pagePath); errorValue != nil {
		t.Fatalf("a file a get answered was removed: %v", errorValue)
	}
}

func TestWhatTheProgramKeepsForItselfIsLeftOutOfTheAnswer(t *testing.T) {
	response := invokeBrowser(t, browserServiceRecordedBy(&commandLineRecorder{}), browserReadToolName, `{"commands":[["snapshot"]]}`)

	if strings.Contains(response.Content, "lifecycle") || strings.Contains(response.Content, "9230") || !strings.Contains(response.Content, "[ref=e7]") {
		t.Fatalf("the answer is %s", response.Content)
	}
}
