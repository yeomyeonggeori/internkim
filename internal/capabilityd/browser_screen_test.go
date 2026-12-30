package capabilityd

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	browserruntime "github.com/yeomyeonggeori/internkim/internal/browser"
	"github.com/yeomyeonggeori/internkim/internal/browserstation"
	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

type screenFixture struct {
	*handoffFixture
	mutex     sync.Mutex
	ran       []string
	whenRun   func(command string)
	screenURL string
}

func newScreenFixture(t *testing.T) *screenFixture {
	t.Helper()
	fixture := &screenFixture{handoffFixture: newHandoffFixture(t), whenRun: func(string) {}}
	fixture.service.browserLocations = &browserLocations{}
	fixture.service.companyDesks = &browserstation.Desks{}
	fixture.service.readCookieJarDigest = func(context.Context, browserruntime.DeviceBrowser, string) (string, error) { return "cookies", nil }
	answer := fixture.service.RunCommand
	fixture.service.RunCommand = func(ctx context.Context, path string, arguments []string, environment []string, input []byte) ([]byte, error) {
		command := strings.Join(slices.DeleteFunc(slices.Clone(arguments[6:]), func(word string) bool { return word == "--json" || word == "-i" }), " ")
		fixture.mutex.Lock()
		fixture.ran = append(fixture.ran, command)
		fixture.mutex.Unlock()
		fixture.whenRun(command)
		if command == "snapshot" {
			return []byte(`{"success":true,"data":{"snapshot":"- heading \"Signed in\" [ref=e1]"}}`), nil
		}
		return answer(ctx, path, arguments, environment, input)
	}
	return fixture
}

func (fixture *screenFixture) ask(t *testing.T, what string, asked browserScreenRequest) (int, browserScreenAnswer) {
	t.Helper()
	document, _ := json.Marshal(asked)
	recorder := httptest.NewRecorder()
	fixture.service.router().ServeHTTP(recorder, httptest.NewRequest(http.MethodPost, browserScreenPath+what, strings.NewReader(string(document))))
	var answer browserScreenAnswer
	_ = json.Unmarshal(recorder.Body.Bytes(), &answer)
	return recorder.Code, answer
}

func (fixture *screenFixture) commandsRun() []string {
	fixture.mutex.Lock()
	defer fixture.mutex.Unlock()
	return slices.Clone(fixture.ran)
}

const sampleRequester = "sample@example.com"

func TestABrowserTakenInTheMiddleOfACallIsWaitedForAndReadAgain(t *testing.T) {
	fixture := newScreenFixture(t)
	taken := make(chan browserScreenAnswer, 1)
	fixture.whenRun = func(command string) {
		if command != "click @e1" {
			return
		}
		go func() {
			_, answer := fixture.ask(t, "take-over", browserScreenRequest{RequesterEmail: sampleRequester})
			taken <- answer
			fixture.relay.setStatus(relayHandoffDone)
		}()
		time.Sleep(50 * time.Millisecond)
	}
	fixture.invoke(t, "browser_read", `{"commands":[["snapshot"]]}`, askedIn(sampleRequester))

	response := fixture.invoke(t, "browser_act", `{"commands":[["click","@e1"],["click","@e2"]]}`, askedIn(sampleRequester))

	if answer := <-taken; answer.HandoffID == "" || answer.HandoffID != fixture.relay.registered(t).HandoffID || !fixture.relay.registered(t).IsTakenOver {
		t.Fatalf("taking over answered %+v and registered %+v", answer, fixture.relay.registered(t))
	}
	for _, said := range []string{"[\"click\",\"@e1\"]", handedBackMessage, "Signed in"} {
		if !strings.Contains(response.Content, said) {
			t.Fatalf("the call answered %q without %q", response.Content, said)
		}
	}
	if slices.Contains(fixture.commandsRun(), "click @e2") {
		t.Fatalf("a command ran in a browser the requester holds: %v", fixture.commandsRun())
	}
	if next := fixture.invoke(t, "browser_act", `{"commands":[["click","@e3"]]}`, askedIn(sampleRequester)); next.Outcome != capabilities.ToolOutcomeSucceeded {
		t.Fatalf("the agent goes on once it has read the page again, got %+v", next)
	}
}

func TestTheFirstCallAfterATakeoverRunsNothingAndReadsThePage(t *testing.T) {
	fixture := newScreenFixture(t)
	fixture.invoke(t, "browser_read", `{"commands":[["snapshot"]]}`, askedIn(sampleRequester))
	fixture.ask(t, "take-over", browserScreenRequest{RequesterEmail: sampleRequester})

	waiting, cancel := context.WithTimeout(context.Background(), 50*time.Millisecond)
	defer cancel()
	request := capabilities.ToolInvokeRequest{ToolName: browserActToolName, Input: json.RawMessage(`{"commands":[["click","@e2"]]}`), Context: capabilities.ToolInvokeContext{RequesterEmail: sampleRequester}}
	tooEarly, _ := fixture.service.invokeDeviceBrowserTool(waiting, request)
	fixture.relay.setStatus(relayHandoffDone)
	handedBack, _ := fixture.service.invokeDeviceBrowserTool(context.Background(), request)

	if !strings.Contains(tooEarly.Content, stillInTheirHandsMessage) {
		t.Fatalf("while the requester holds it the call answered %q", tooEarly.Content)
	}
	if !strings.Contains(handedBack.Content, nothingRanMessage+handedBackMessage) || !strings.Contains(handedBack.Content, "Signed in") || slices.Contains(fixture.commandsRun(), "click @e2") {
		t.Fatalf("handed back, the call answered %q after running %v", handedBack.Content, fixture.commandsRun())
	}
}

func TestAPersonIsShownOnlyABrowserThatIsOpenForThem(t *testing.T) {
	fixture := newScreenFixture(t)
	fixture.invoke(t, "browser_read", `{"commands":[["snapshot"]]}`, askedIn(sampleRequester))

	found, answer := fixture.ask(t, "look", browserScreenRequest{RequesterEmail: "Sample@example.com "})
	missing, _ := fixture.ask(t, "look", browserScreenRequest{RequesterEmail: "other@example.com"})
	untaken, _ := fixture.ask(t, "take-over", browserScreenRequest{RequesterEmail: "other@example.com"})

	if found != http.StatusOK || answer.Place != theCompanyComputer || answer.HandoffID != "" {
		t.Fatalf("looking answered %d %+v", found, answer)
	}
	if missing != http.StatusNotFound || untaken != http.StatusNotFound {
		t.Fatalf("someone with no browser was answered %d and %d", missing, untaken)
	}
}

func TestPressingTwiceTakesTheBrowserOnce(t *testing.T) {
	fixture := newScreenFixture(t)
	fixture.invoke(t, "browser_read", `{"commands":[["snapshot"]]}`, askedIn(sampleRequester))
	fixture.relay.setStatus(relayHandoffOpen)
	var pressing sync.WaitGroup
	answers := make([]browserScreenAnswer, 2)
	for index := range answers {
		pressing.Go(func() {
			_, answers[index] = fixture.ask(t, "take-over", browserScreenRequest{RequesterEmail: sampleRequester})
		})
	}
	pressing.Wait()

	if answers[0].HandoffID == "" || answers[0].HandoffID != answers[1].HandoffID || answers[0].HandoffID != fixture.relay.registered(t).HandoffID {
		t.Fatalf("two presses answered %+v", answers)
	}
}

func TestABrowserTakenAndHandedBackStaysWhereThePersonSignedIn(t *testing.T) {
	fixture := newScreenFixture(t)
	fixture.invoke(t, "browser_read", `{"commands":[["snapshot"]]}`, askedIn(sampleRequester))
	fixture.ask(t, "take-over", browserScreenRequest{RequesterEmail: sampleRequester})
	fixture.relay.setStatus(relayHandoffDone)

	_, answer := fixture.ask(t, "look", browserScreenRequest{RequesterEmail: sampleRequester})

	if location, _ := fixture.service.browserLocations.locationOf(sampleRequester); answer.HandoffID != "" || !location.isPinned || location.place != theCompanyComputer {
		t.Fatalf("handed back, looking answered %+v and the browser is looked for at %+v", answer, location)
	}
}

func TestABrowserAboutToBeHandedOverIsStillWatchedAndNotTakenFirst(t *testing.T) {
	fixture := newScreenFixture(t)
	handoffTargetOf(t, fixture.invoke(t, "browser_handoff", `{"because":"sign_in","step":"sign in"}`, askedIn(sampleRequester)))

	_, watched := fixture.ask(t, "look", browserScreenRequest{RequesterEmail: sampleRequester})
	taken, _ := fixture.ask(t, "take-over", browserScreenRequest{RequesterEmail: sampleRequester})
	fixture.relay.setStatus(relayHandoffOpen)
	_, opened := fixture.ask(t, "look", browserScreenRequest{RequesterEmail: sampleRequester})

	if watched.HandoffID != "" || watched.Place != theCompanyComputer || taken != http.StatusBadGateway {
		t.Fatalf("before its question, looking answered %+v and taking it answered %d", watched, taken)
	}
	if opened.HandoffID == "" {
		t.Fatal("once its question is asked, the hand-over is not named")
	}
}

func TestATakeoverTheRelayDoesNotHearOfLeavesTheBrowserWithTheAgent(t *testing.T) {
	fixture := newScreenFixture(t)
	fixture.invoke(t, "browser_read", `{"commands":[["snapshot"]]}`, askedIn(sampleRequester))
	fixture.service.Configuration.RelayBaseURL = "http://127.0.0.1:1"

	status, _ := fixture.ask(t, "take-over", browserScreenRequest{RequesterEmail: sampleRequester})
	response := fixture.invoke(t, "browser_act", `{"commands":[["click","@e1"]]}`, askedIn(sampleRequester))

	if status != http.StatusBadGateway || response.Outcome != capabilities.ToolOutcomeSucceeded {
		t.Fatalf("after a takeover answered %d the agent was answered %+v", status, response)
	}
}
