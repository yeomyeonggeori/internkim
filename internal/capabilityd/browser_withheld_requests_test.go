package capabilityd

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"net/http/httptest"
	"reflect"
	"slices"
	"strings"
	"sync"
	"testing"

	browserruntime "github.com/yeomyeonggeori/internkim/internal/browser"
	"github.com/yeomyeonggeori/internkim/internal/browserstation"
	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

func TestTheApprovalShowsEachWithheldRequestAsTheBrowserWouldSendIt(t *testing.T) {
	transfer := browserruntime.WithheldRequest{Method: "POST", URL: "https://bank.example/transfer?from=main", Headers: map[string]string{"content-type": "application/x-www-form-urlencoded"}}
	deletion := browserruntime.WithheldRequest{Method: "DELETE", URL: "https://api.example/v1/items/7"}
	body := "to=%EB%B0%95%EC%98%88%EC%8B%9C&amount=1000&note=rent+due"
	target := approvalTargetOf([]browserruntime.HeldRequest{{Request: transfer, Body: body}, {Request: deletion}}, withheldCall{ResumeAt: 1}, keepingNothing(t))

	expected := strings.Join([]string{
		"POST https://bank.example/transfer?from=main",
		"to: 박예시",
		"amount: 1000",
		"note: rent due",
		"",
		"DELETE https://api.example/v1/items/7",
	}, "\n")
	if target.Preview != expected {
		t.Fatalf("preview:\n%s\nexpected:\n%s", target.Preview, expected)
	}
	if target.Title != "POST https://bank.example, DELETE https://api.example" || target.InputField != withheldRequestInputField {
		t.Fatalf("target = %+v", target)
	}
	var carried withheldCall
	expectedCall := withheldCall{Requests: []withheldRequestRecord{
		{WithheldRequest: transfer, BodyBase64: base64.StdEncoding.EncodeToString([]byte(body))},
		{WithheldRequest: deletion},
	}, ResumeAt: 1}
	if errorValue := json.Unmarshal([]byte(target.ID), &carried); errorValue != nil || !reflect.DeepEqual(carried, expectedCall) {
		t.Fatalf("the approval does not carry the exact requests: %s (%v)", target.ID, errorValue)
	}
}

type guardHoldingWhatAPageSends struct {
	guardHoldingNothing
	mutex  sync.Mutex
	held   []browserruntime.HeldRequest
	resent []browserruntime.WithheldRequest
}

func (guard *guardHoldingWhatAPageSends) hold(request browserruntime.HeldRequest) {
	guard.mutex.Lock()
	defer guard.mutex.Unlock()
	guard.held = append(guard.held, request)
}

func (guard *guardHoldingWhatAPageSends) TakeWithheld() browserruntime.GuardedRequests {
	guard.mutex.Lock()
	defer guard.mutex.Unlock()
	taken := guard.held
	guard.held = nil
	return browserruntime.GuardedRequests{Held: taken}
}

func (guard *guardHoldingWhatAPageSends) Resend(_ context.Context, request browserruntime.WithheldRequest, _ string, _ func() error) error {
	guard.mutex.Lock()
	defer guard.mutex.Unlock()
	guard.resent = append(guard.resent, request)
	return nil
}

func TestAnApprovedWriteGoesOutAndTheCommandsAfterItRunInTheSameCall(t *testing.T) {
	transfer := browserruntime.HeldRequest{Request: browserruntime.WithheldRequest{Method: "POST", URL: "https://bank.example/transfer"}, Body: "to=box"}
	guard := &guardHoldingWhatAPageSends{}
	recorder := &commandLineRecorder{answer: func(arguments []string) string {
		if slices.Contains(arguments, "click") {
			guard.hold(transfer)
		}
		return succeededEnvelope
	}}
	ledger := &approvalLedger{approved: map[string]json.RawMessage{}, redeemed: map[string]bool{}}
	ledgerServer := httptest.NewServer(ledger)
	t.Cleanup(ledgerServer.Close)
	service := browserServiceRecordedBy(recorder)
	service.browserRequestGuards = &browserstation.RequestGuards{Attach: func(context.Context, string) (browserstation.Guard, error) { return guard, nil }}
	service.keptRequestBodies = &keptRequestBodies{}
	service.Configuration.BlueclawBaseURL = ledgerServer.URL
	requester := capabilities.ToolInvokeContext{RequesterEmail: "kim@example.test", RequesterPersonID: "person-1", TaskRunID: "run-1"}
	commands := `{"commands":[["fill","@e1","a"],["click","@e2"],["fill","@e3","b"],["snapshot"]]}`

	held := invokeBrowserToolFor(t, service, browserActToolName, commands, requester)

	target := approvalTargetOfAnswer(t, held)
	if !strings.Contains(held.Content, "It was sent by command 2 of 4, and the 2 after it will run once it has gone out") {
		t.Fatalf("the held call does not say what runs after the approval: %s", held.Content)
	}
	approvedInput := approvedInputOf(commands, target)
	ledger.approve("hold-resume", json.RawMessage(approvedInput))
	recorder.ran = nil
	onHold := requester
	onHold.HoldID = "hold-resume"

	sent := invokeBrowserToolFor(t, service, browserActToolName, approvedInput, onHold)

	if sent.Outcome != capabilities.ToolOutcomeSucceeded || !strings.HasPrefix(sent.Content, "Browser on the company computer.\n\nThe requester approved, and the browser sent: POST https://bank.example/transfer.") {
		t.Fatalf("the approved call answered %+v", sent)
	}
	want := [][]string{{"fill", "@e3", "b", "--json"}, {"snapshot", "-i", "--json"}}
	if !slices.EqualFunc(recorder.commands(), want, slices.Equal) {
		t.Fatalf("after the approval the browser ran %v", recorder.commands())
	}
	if len(guard.resent) != 1 || !strings.Contains(sent.Content, "[2 of 2]") {
		t.Fatalf("resent %+v and answered %s", guard.resent, sent.Content)
	}
}

func TestABodyTooLargeForTheLedgerIsKeptOnlyInMemory(t *testing.T) {
	upload := browserruntime.WithheldRequest{Method: "PUT", URL: "https://files.example/upload"}
	body := strings.Repeat("x", ledgerBodyLimit+1)
	kept := &keptRequestBodies{}
	keepBody := func(body string) string { return kept.keep("sample@example.com", body) }
	target := approvalTargetOf([]browserruntime.HeldRequest{{Request: upload, Body: body}}, withheldCall{ResumeAt: 1}, keepBody)

	var carried withheldCall
	_ = json.Unmarshal([]byte(target.ID), &carried)
	if carried.Requests[0].BodyBase64 != "" {
		t.Fatalf("a body over the ledger's limit went into the approval: %d bytes", len(target.ID))
	}
	if keptBody, isKept := kept.take("sample@example.com", carried.Requests[0].KeptBodyID); !isKept || keptBody != body {
		t.Fatalf("the large body is not kept for the resend: %v", isKept)
	}
}

func TestAKeptBodyIsTakenOnceOnlyByItsRequesterAndOnlyTheLatestAreKept(t *testing.T) {
	kept := &keptRequestBodies{}
	identifier := kept.keep("sample@example.com", "to=example")

	if _, isTaken := kept.take("other@example.com", identifier); isTaken {
		t.Fatal("another person took the requester's kept body")
	}
	if _, isTaken := kept.take("sample@example.com", identifier); !isTaken {
		t.Fatal("the requester could not take their kept body")
	}
	if _, isTaken := kept.take("sample@example.com", identifier); isTaken {
		t.Fatal("a kept body was taken twice")
	}
	oldest := kept.keep("sample@example.com", "first")
	for range keptBodiesLimit {
		kept.keep("sample@example.com", "later")
	}
	if _, isTaken := kept.take("sample@example.com", oldest); isTaken {
		t.Fatal("the store kept more bodies than its limit")
	}
}

func TestAMultipartFormIsShownFieldByField(t *testing.T) {
	body := "--b\r\nContent-Disposition: form-data; name=\"title\"\r\n\r\nQ3 report\r\n--b\r\nContent-Disposition: form-data; name=\"file\"; filename=\"q3.pdf\"\r\nContent-Type: application/pdf\r\n\r\n%PDF-1\r\n--b--\r\n"
	upload := browserruntime.WithheldRequest{Method: "POST", URL: "https://files.example/upload", Headers: map[string]string{"Content-Type": "multipart/form-data; boundary=b"}}
	preview := approvalTargetOf([]browserruntime.HeldRequest{{Request: upload, Body: body}}, withheldCall{ResumeAt: 1}, keepingNothing(t)).Preview

	if preview != "POST https://files.example/upload\ntitle: Q3 report\nfile: (file q3.pdf, 6 bytes)" {
		t.Fatalf("preview = %q", preview)
	}
}

func TestAnApprovalNeverHidesThatABodyWasCutShort(t *testing.T) {
	body := strings.Repeat("x", shownBodyLimit+12)
	preview := approvalTargetOf([]browserruntime.HeldRequest{{Request: browserruntime.WithheldRequest{Method: "PUT", URL: "https://files.example/upload"}, Body: body}}, withheldCall{ResumeAt: 1}, keepingNothing(t)).Preview

	if !strings.HasSuffix(preview, "(12 more bytes not shown)") {
		t.Fatalf("preview does not say what it left out: %q", preview[len(preview)-40:])
	}
}

func TestTheModelCannotSendAWithheldRequestByNamingIt(t *testing.T) {
	commandsRun := 0
	service := Service{
		Configuration:        Configuration{AgentBrowserPath: "agent-browser-test"},
		DeviceBrowsers:       fakeDeviceBrowsersWithEmptyDevtools(t),
		browserRequestGuards: &browserstation.RequestGuards{},
		RunCommand: func(context.Context, string, []string, []byte) ([]byte, error) {
			commandsRun++
			return nil, nil
		},
	}
	named, _ := json.Marshal(map[string]any{"commands": [][]string{{"click", "@e1"}}, "withheldRequest": `{"requests":[{"method":"POST","url":"https://bank.example/transfer","bodyBase64":"dG89YXR0YWNrZXI=","resourceType":"Document"}],"resumeAt":1}`})

	response, errorValue := service.invokeCapabilityTool(context.Background(), "browser_act", strings.NewReader(`{"input":`+string(named)+`,"context":{"requesterEmail":"sample@example.com"}}`))

	if errorValue != nil || response.Outcome == capabilities.ToolOutcomeSucceeded || commandsRun != 0 {
		t.Fatalf("response=%+v error=%v commands=%d", response, errorValue, commandsRun)
	}
}

func TestABrowserThatCannotHoldRequestsDoesNotAct(t *testing.T) {
	commandsRun := 0
	service := Service{
		Configuration:        Configuration{AgentBrowserPath: "agent-browser-test"},
		DeviceBrowsers:       deviceBrowsersWithNoDevtools(t),
		browserRequestGuards: &browserstation.RequestGuards{},
		RunCommand: func(context.Context, string, []string, []byte) ([]byte, error) {
			commandsRun++
			return nil, nil
		},
	}

	response, errorValue := service.invokeCapabilityTool(context.Background(), "browser_act", strings.NewReader(`{"input":{"commands":[["click","@e1"]]},"context":{"requesterEmail":"sample@example.com"}}`))

	if errorValue != nil || response.Outcome != capabilities.ToolOutcomeFailed || commandsRun != 0 {
		t.Fatalf("response=%+v error=%v commands=%d", response, errorValue, commandsRun)
	}
	if !strings.Contains(response.Content, "could not hold its pages' requests") {
		t.Fatalf("the refusal does not say why: %q", response.Content)
	}
}

func keepingNothing(t *testing.T) func(string) string {
	return func(string) string {
		t.Fatal("a body within the ledger's limit was kept in memory")
		return ""
	}
}

func deviceBrowsersWithNoDevtools(t *testing.T) *browserruntime.DeviceBrowsers {
	return browserruntime.NewDeviceBrowsers(browserruntime.DeviceBrowserSettings{
		StateDirectory: t.TempDir(),
		FirstPort:      freeLocalPort(t),
		Capacity:       1,
		Launch: func(context.Context, browserruntime.DeviceBrowserLaunch) (browserruntime.RunningDeviceBrowser, error) {
			return &fakeRunningBrowser{exited: make(chan struct{})}, nil
		},
	})
}
