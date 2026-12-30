package capabilityd

import (
	"cmp"
	"context"
	"encoding/json"
	"fmt"
	"github.com/yeomyeonggeori/internkim/internal/browserstation"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	browserruntime "github.com/yeomyeonggeori/internkim/internal/browser"
	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

type fakeRelay struct {
	mutex         sync.Mutex
	registrations []relayHandoffRegistration
	status        string
	code          string
	desktopWork   []postedDesktopWork
	desktopAnswer string
}

func (relay *fakeRelay) serve(writer http.ResponseWriter, request *http.Request) {
	relay.mutex.Lock()
	defer relay.mutex.Unlock()
	if request.Method == http.MethodPost && request.URL.Path == relayHandoffsPath {
		var registration relayHandoffRegistration
		_ = json.NewDecoder(request.Body).Decode(&registration)
		relay.registrations = append(relay.registrations, registration)
		writer.WriteHeader(http.StatusCreated)
		return
	}
	if request.Method == http.MethodPost && request.URL.Path == relayDesktopWorkPath {
		var posted postedDesktopWork
		_ = json.NewDecoder(request.Body).Decode(&posted)
		if posted.Needs == desktopStationCapability {
			fmt.Fprint(writer, `{"status":503,"body":{"reason":"cannot_run"}}`)
			return
		}
		relay.desktopWork = append(relay.desktopWork, posted)
		fmt.Fprint(writer, cmp.Or(relay.desktopAnswer, `{"status":200,"body":{"output":"{\"ok\":true,\"command\":\"launch\",\"data\":{}}"}}`))
		return
	}
	if request.Method == http.MethodGet && strings.HasPrefix(request.URL.Path, relayHandoffsPath+"/") {
		_ = json.NewEncoder(writer).Encode(relayHandoffStatus{Status: relay.status, SignInOrigin: "https://portal.example.com", Code: relay.code})
		return
	}
	writer.WriteHeader(http.StatusNotFound)
}

func (relay *fakeRelay) setStatus(status string) {
	relay.mutex.Lock()
	defer relay.mutex.Unlock()
	relay.status = status
}

func (relay *fakeRelay) finishWithCode(code string) {
	relay.mutex.Lock()
	defer relay.mutex.Unlock()
	relay.status, relay.code = relayHandoffDone, code
}

func (relay *fakeRelay) registered(t *testing.T) relayHandoffRegistration {
	t.Helper()
	relay.mutex.Lock()
	defer relay.mutex.Unlock()
	if len(relay.registrations) != 1 {
		t.Fatalf("expected one hand-over registered with the relay, got %+v", relay.registrations)
	}
	return relay.registrations[0]
}

type handoffFixture struct {
	service Service
	relay   *fakeRelay
	ledger  []heldCallRedemption
}

func newHandoffFixture(t *testing.T) *handoffFixture {
	t.Helper()
	digests := []string{"before", "after"}
	fixture := &handoffFixture{relay: &fakeRelay{status: relayHandoffWaiting}}
	relayServer := httptest.NewServer(http.HandlerFunc(fixture.relay.serve))
	t.Cleanup(relayServer.Close)
	ledgerServer := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		var redemption heldCallRedemption
		_ = json.NewDecoder(request.Body).Decode(&redemption)
		fixture.ledger = append(fixture.ledger, redemption)
	}))
	t.Cleanup(ledgerServer.Close)
	fixture.service = Service{
		Configuration:   Configuration{AgentBrowserPath: "agent-browser-test", RelayBaseURL: relayServer.URL, BlueclawBaseURL: ledgerServer.URL},
		DeviceBrowsers:  fakeDeviceBrowsers(4, time.Now()),
		browserHandoffs: &browserHandoffs{},
		desktopHandoffs: &browserHandoffs{},
		secretHandoffs:  &browserHandoffs{},
		readShownPage: func(context.Context, browserruntime.DeviceBrowser) (browserruntime.ShownPage, error) {
			return browserruntime.ShownPage{URL: "https://portal.example.com/login?next=%2Finvoices", SocketURL: "ws://127.0.0.1:9230/devtools/page/1"}, nil
		},
		readCookieJarDigest: func(context.Context, browserruntime.DeviceBrowser, string) (string, error) {
			digest := digests[0]
			digests = digests[1:]
			return digest, nil
		},
		RunCommand: func(context.Context, string, []string, []string, []byte) ([]byte, error) {
			return []byte(`{"success":true,"data":{"snapshot":"","refs":{}}}`), nil
		},
	}
	return fixture
}

func (fixture *handoffFixture) invoke(t *testing.T, toolName string, input string, requestContext map[string]string) capabilities.ToolInvokeResponse {
	t.Helper()
	document, _ := json.Marshal(map[string]any{"input": json.RawMessage(input), "context": requestContext})
	response, errorValue := fixture.service.invokeCapabilityTool(context.Background(), toolName, strings.NewReader(string(document)))
	if errorValue != nil {
		t.Fatalf("%s: %v", toolName, errorValue)
	}
	return response
}

func askedIn(requesterEmail string) map[string]string {
	return map[string]string{"requesterEmail": requesterEmail, "requesterPersonID": "person-sample", "conversationID": "conversation-1"}
}

func handoffTargetOf(t *testing.T, response capabilities.ToolInvokeResponse) capabilities.ApprovalTarget {
	t.Helper()
	var refusal struct {
		ApprovalTarget capabilities.ApprovalTarget `json:"approvalTarget"`
	}
	if response.ErrorCode != "approval_required" || json.Unmarshal(response.Result, &refusal) != nil {
		t.Fatalf("expected the hand-over to wait on the requester, got %+v", response)
	}
	return refusal.ApprovalTarget
}

func TestAHandOverWaitsOnTheRequesterAndKeepsTheModelOutOfTheirBrowser(t *testing.T) {
	fixture := newHandoffFixture(t)

	target := handoffTargetOf(t, fixture.invoke(t, "browser_handoff", `{"because":"sign_in","step":"sign in to the vendor portal"}`, askedIn("sample@example.com")))

	registration := fixture.relay.registered(t)
	if target.HandoffID == "" || target.HandoffID != registration.HandoffID || target.ID != target.HandoffID || target.InputField != "handoff" {
		t.Fatalf("the hold must name the hand-over the relay opens, got target %+v and registration %+v", target, registration)
	}
	if registration.Place != theCompanyComputer || registration.IsTakenOver {
		t.Fatalf("the relay must learn where the page is and that it waits to be taken, got %+v", registration)
	}
	if target.Title != "https://portal.example.com" || registration.SignInOrigin != "https://portal.example.com" || registration.RequesterEmail != "sample@example.com" {
		t.Fatalf("the hand-over names the origin and the requester only, got %+v %+v", target, registration)
	}
	for toolName, input := range map[string]string{"browser_read": `{"commands":[["snapshot"]]}`, "browser_act": `{"commands":[["click","@e1"]]}`, "browser_handoff": `{"because":"sign_in","step":"sign in"}`} {
		if response := fixture.invoke(t, toolName, input, askedIn("sample@example.com")); response.Outcome != capabilities.ToolOutcomeFailed || !strings.Contains(response.Content, "in their own hands") {
			t.Fatalf("%s ran in a browser the requester holds: %+v", toolName, response)
		}
	}
	if response := fixture.invoke(t, "browser_read", `{"commands":[["snapshot"]]}`, askedIn("other@example.com")); response.Outcome != capabilities.ToolOutcomeSucceeded {
		t.Fatalf("another person's browser is not handed over, got %+v", response)
	}
}

func TestTheHandedBackBrowserReportsHowItEndedAndWhetherTheSignInChangedItsCookies(t *testing.T) {
	fixture := newHandoffFixture(t)
	target := handoffTargetOf(t, fixture.invoke(t, "browser_handoff", `{"because":"sign_in","step":"sign in to the vendor portal"}`, askedIn("sample@example.com")))
	fixture.relay.setStatus(relayHandoffDone)
	onTheHold := askedIn("sample@example.com")
	onTheHold["holdID"] = "hold-1"
	onTheHold["taskRunID"] = "run-1"

	response := fixture.invoke(t, "browser_handoff", `{"because":"sign_in","step":"sign in to the vendor portal","handoff":"`+target.HandoffID+`"}`, onTheHold)

	var result browserHandoffResult
	if response.Outcome != capabilities.ToolOutcomeSucceeded || json.Unmarshal(response.Result, &result) != nil {
		t.Fatalf("expected the outcome of the hand-over, got %+v", response)
	}
	if result.Ended != "done" || result.Origin != "https://portal.example.com" || result.SignInOrigin != "https://portal.example.com" || result.SignInCookiesChanged == nil || !*result.SignInCookiesChanged {
		t.Fatalf("the model is told how it ended, the origin and whether the cookies changed, got %+v", result)
	}
	if len(fixture.ledger) != 1 || fixture.ledger[0].HoldID != "hold-1" {
		t.Fatalf("the report is given only once the ledger redeems the hold, got %+v", fixture.ledger)
	}
	if response := fixture.invoke(t, "browser_read", `{"commands":[["snapshot"]]}`, askedIn("sample@example.com")); response.Outcome != capabilities.ToolOutcomeSucceeded {
		t.Fatalf("the agent drives the browser again once it is handed back, got %+v", response)
	}
}

func TestAfterAnUnfinishedHandOverTheBrowserIsStillWhereItWasHandedOver(t *testing.T) {
	fixture := newHandoffFixture(t)
	now := time.Now()
	fixture.service.browserLocations = &browserLocations{now: func() time.Time { return now }}
	target := handoffTargetOf(t, fixture.invoke(t, "browser_handoff", `{"because":"sign_in","step":"sign in"}`, askedIn("sample@example.com")))
	now = now.Add(browserHandoffLifetime)
	fixture.relay.setStatus(relayHandoffAbandoned)
	onTheHold := askedIn("sample@example.com")
	onTheHold["holdID"], onTheHold["taskRunID"] = "hold-1", "run-1"

	fixture.invoke(t, "browser_handoff", `{"because":"sign_in","step":"sign in","handoff":"`+target.HandoffID+`"}`, onTheHold)

	if location, _ := fixture.service.browserLocations.locationOf("sample@example.com"); location.place != theCompanyComputer || location.isPinned {
		t.Fatalf("the browser handed over on the company computer is now looked for at %+v", location)
	}
}

func TestABrowserThatWasNotHandedOverIsNotHeld(t *testing.T) {
	fixture := newHandoffFixture(t)
	fixture.service.DeviceBrowsers = fakeDeviceBrowsers(1, time.Now())
	fixture.service.Configuration.RelayBaseURL = "http://127.0.0.1:1"

	refused := fixture.invoke(t, "browser_handoff", `{"because":"sign_in","step":"sign in"}`, askedIn("sample@example.com"))
	response := fixture.invoke(t, "browser_read", `{"commands":[["snapshot"]]}`, askedIn("other@example.com"))

	if refused.Outcome != capabilities.ToolOutcomeFailed || response.Outcome != capabilities.ToolOutcomeSucceeded {
		t.Fatalf("after %q the only browser was kept from the next person: %+v", refused.Content, response)
	}
}

func TestAStepThatIsNotTheRequestersAloneIsNotHandedOver(t *testing.T) {
	fixture := newHandoffFixture(t)
	for _, input := range []string{`{"step":"choose the two images in the file dialog"}`, `{"because":"file_chooser","step":"choose the two images in the file dialog"}`} {
		response := fixture.invoke(t, "browser_handoff", input, askedIn("sample@example.com"))
		if response.ErrorCode != "invalid_input" || !strings.Contains(response.Content, "because") {
			t.Fatalf("%s answered %+v", input, response)
		}
	}
}

func TestAHandoffTheModelNamesWithoutAHoldIsRefused(t *testing.T) {
	fixture := newHandoffFixture(t)

	response := fixture.invoke(t, "browser_handoff", `{"because":"sign_in","step":"sign in","handoff":"invented"}`, askedIn("sample@example.com"))

	if response.Outcome != capabilities.ToolOutcomeFailed || !strings.Contains(response.Content, "set only by the runtime") || len(fixture.ledger) != 0 {
		t.Fatalf("a model-set handoff must be refused before anything is read, got %+v", response)
	}
}

func TestAHandOverOutsideAConversationIsRefused(t *testing.T) {
	fixture := newHandoffFixture(t)

	response := fixture.invoke(t, "browser_handoff", `{"because":"sign_in","step":"sign in"}`, map[string]string{"requesterEmail": "sample@example.com"})

	if response.Outcome != capabilities.ToolOutcomeFailed || fixture.service.browserHandoffs.isHandedOver("sample@example.com") {
		t.Fatalf("nobody can take a browser handed over outside a conversation, got %+v", response)
	}
}

func TestAHandOverTheRequesterDeclinedUnlocksTheBrowserWithoutAnotherCall(t *testing.T) {
	fixture := newHandoffFixture(t)
	handoffTargetOf(t, fixture.invoke(t, "browser_handoff", `{"because":"sign_in","step":"sign in to the vendor portal"}`, askedIn("sample@example.com")))

	fixture.relay.setStatus(relayHandoffAbandoned)

	deadline := time.Now().Add(3 * handoffWatchInterval)
	for fixture.service.browserHandoffs.isHandedOver("sample@example.com") {
		if time.Now().After(deadline) {
			t.Fatal("a hand-over the relay ended still locks the browser")
		}
		time.Sleep(50 * time.Millisecond)
	}
}

type chromeOnTheRequestersComputer struct {
	handedOverAs string
}

func (chrome *chromeOnTheRequestersComputer) Answer(_ context.Context, request browserstation.Request) (browserstation.Answer, error) {
	if request.Kind != browserstation.KindHandOver {
		return browserstation.Answer{}, nil
	}
	chrome.handedOverAs = request.HandoffID
	return browserstation.Answer{Page: &browserstation.Page{URL: "https://portal.example.com/login", CookieDigest: "before", Windowed: true}}, nil
}

func TestOnlyAHandedOverBrowserIsFinishedByHandingItBack(t *testing.T) {
	theAgentsBrowser := openHandoff{place: theCompanyComputer, signInOrigin: "https://portal.example.com"}
	others := map[string]openHandoff{
		"a window in front of them": {place: theRequestersComputer, signInOrigin: "https://portal.example.com", windowed: true},
		"an app on their computer":  {place: theRequestersDesktop, app: "System Settings"},
		"their computer":            {place: theRequestersDesktop},
		"a secret":                  {place: theSecretPage, requirement: &secretRequirement{Name: "github"}},
		"a connection":              {place: theConnectionPage, redirect: &redirectRequirement{Server: "calendar", Host: "accounts.example.com"}},
	}

	if facts := handedOverFactsOf(theAgentsBrowser); !strings.Contains(facts.FinishedBy, "browser back") {
		t.Fatalf("the agent's browser is finished by %q", facts.FinishedBy)
	}
	for name, handoff := range others {
		facts := handedOverFactsOf(handoff)
		if facts.LinkOpens == "" || facts.FinishedBy == "" || strings.Contains(facts.FinishedBy, "browser") {
			t.Errorf("%s is told of as %+v", name, facts)
		}
	}
}

func TestABrowserHandedOverInItsOwnWindowTellsTheRelayToShowNoScreen(t *testing.T) {
	fixture := newHandoffFixture(t)
	chrome := &chromeOnTheRequestersComputer{}
	fixture.service.requesterBrowserStations = chrome

	target := handoffTargetOf(t, fixture.invoke(t, "browser_handoff", `{"because":"sign_in","step":"sign in to the vendor portal"}`, askedIn("sample@example.com")))
	if !strings.Contains(string(target.Facts), "in front of the requester on their own computer") {
		t.Fatalf("the message asking for the step must learn the browser is already a window in front of the requester, got facts %s", target.Facts)
	}
	if chrome.handedOverAs == "" || chrome.handedOverAs != target.HandoffID {
		t.Fatalf("the computer was handed handoff %q, want %q so its app can offer to hand that one back", chrome.handedOverAs, target.HandoffID)
	}

	registration := fixture.relay.registered(t)
	if registration.Place != theRequestersComputer || !registration.IsWindowed || registration.SignInOrigin != "https://portal.example.com" {
		t.Fatalf("the relay must learn the browser is a window on the requester's computer, got %+v", registration)
	}
}
