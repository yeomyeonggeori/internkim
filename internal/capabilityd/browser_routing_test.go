package capabilityd

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	browserruntime "github.com/yeomyeonggeori/internkim/internal/browser"
	"github.com/yeomyeonggeori/internkim/internal/browserstation"
	"github.com/yeomyeonggeori/internkim/internal/capabilities"
	"github.com/yeomyeonggeori/internkim/internal/commandline"
)

const (
	onTheCompanyComputer    = "Browser on the company computer.\n\n"
	onTheRequestersComputer = "Browser on the requester's computer.\n\n"
	movedToTheCompany       = "Browser on the company computer, moved from the requester's computer: the pages open there are not open here.\n\n"
)

type postedBrowserWork struct {
	RequestID    string                 `json:"requestID"`
	DesktopOwner string                 `json:"desktopOwner"`
	Needs        string                 `json:"needs"`
	Work         browserstation.Request `json:"work"`
}

type stationRelay struct {
	mutex  sync.Mutex
	posted []postedBrowserWork
}

type requestersStation func(browserstation.Request) (int, browserstation.Answer)

func (relay *stationRelay) asked() []postedBrowserWork {
	relay.mutex.Lock()
	defer relay.mutex.Unlock()
	return slices.Clone(relay.posted)
}

func routedBrowserService(t *testing.T, recorder *commandLineRecorder, station requestersStation) (Service, *stationRelay) {
	t.Helper()
	relay := &stationRelay{}
	service := serviceBehindARelay(t, recorder, func(writer http.ResponseWriter, request *http.Request) {
		var posted postedBrowserWork
		if json.NewDecoder(request.Body).Decode(&posted) != nil {
			t.Errorf("the relay was sent something other than desktop work")
		}
		relay.mutex.Lock()
		relay.posted = append(relay.posted, posted)
		relay.mutex.Unlock()
		status, answer := station(posted.Work)
		answer.RequestID = posted.Work.RequestID
		body, _ := json.Marshal(answer)
		if status != http.StatusOK {
			body = []byte(`{"error":"this person has no desktop that can run this"}`)
		}
		fmt.Fprintf(writer, `{"requestID":%q,"status":%d,"body":%s}`, posted.RequestID, status, body)
	})
	return service, relay
}

func serviceBehindARelay(t *testing.T, recorder *commandLineRecorder, relay http.HandlerFunc) Service {
	t.Helper()
	server := httptest.NewServer(relay)
	t.Cleanup(server.Close)
	return serviceWithItsRelayAt(t, recorder, server.URL)
}

func serviceWithItsRelayAt(t *testing.T, recorder *commandLineRecorder, relayURL string) Service {
	t.Helper()
	tokenPath := filepath.Join(t.TempDir(), "service-token")
	if errorValue := os.WriteFile(tokenPath, []byte("host-service-token\n"), 0o600); errorValue != nil {
		t.Fatal(errorValue)
	}
	service := browserServiceRecordedBy(recorder)
	service.Configuration.RelayBaseURL = relayURL
	service.Configuration.ServiceTokenPath = tokenPath
	service.keptRequestBodies = &keptRequestBodies{}
	service.browserHandoffs = &browserHandoffs{}
	service.browserLocations = &browserLocations{}
	service.requesterBrowserStations = relayedBrowserStations{service: service}
	return service
}

func noStationOfTheRequester(browserstation.Request) (int, browserstation.Answer) {
	return http.StatusServiceUnavailable, browserstation.Answer{}
}

func stationThatRan(request browserstation.Request) (int, browserstation.Answer) {
	calls, _ := commandline.NewCalls(request.Kind, browserstation.Program, request.Commands, commandline.TheCompanyComputer)
	calls = calls[min(request.ResumeAt, len(calls)):]
	steps := []commandline.Step{}
	for _, call := range calls {
		steps = append(steps, commandline.Step{Call: call, Answer: commandline.Answer{Output: `{"success":true,"data":{"title":"run on the requester's computer"},"error":null}`}})
	}
	sent := []browserruntime.WithheldRequest{}
	for _, held := range request.Resend {
		sent = append(sent, held.Request)
	}
	return http.StatusOK, browserstation.Answer{Sent: sent, Run: commandline.Run{Steps: steps, Planned: len(calls)}}
}

func TestABrowserCallRunsOnTheCompanyComputerWhenNoDesktopOfTheRequesterRunsAStation(t *testing.T) {
	recorder := &commandLineRecorder{}
	service, relay := routedBrowserService(t, recorder, noStationOfTheRequester)

	first := invokeBrowser(t, service, browserReadToolName, `{"commands":[["snapshot"]]}`)
	second := invokeBrowser(t, service, browserReadToolName, `{"commands":[["snapshot"]]}`)

	asked := relay.asked()
	if len(asked) != 1 || asked[0].Needs != browserStationCapability || asked[0].DesktopOwner != "kim@example.test" || asked[0].Work.Kind != commandline.KindRead || !slices.EqualFunc(asked[0].Work.Commands, [][]string{{"snapshot"}}, slices.Equal) {
		t.Fatalf("the requester's station was asked %+v", asked)
	}
	for _, response := range []capabilities.ToolInvokeResponse{first, second} {
		if response.Outcome != capabilities.ToolOutcomeSucceeded || !strings.HasPrefix(response.Content, onTheCompanyComputer) {
			t.Fatalf("answered %+v", response)
		}
	}
	if len(recorder.ran) != 2 {
		t.Fatalf("the company browser ran %v", recorder.commands())
	}
}

func TestABrowserCallRunsOnTheRequestersComputerWhenItsStationTakesIt(t *testing.T) {
	recorder := &commandLineRecorder{}
	service, relay := routedBrowserService(t, recorder, stationThatRan)

	opened := invokeBrowser(t, service, browserActToolName, `{"commands":[["open","https://example.com"]]}`)
	titled := invokeBrowser(t, service, browserReadToolName, `{"commands":[["get","title"]]}`)

	for _, response := range []capabilities.ToolInvokeResponse{opened, titled} {
		if response.Outcome != capabilities.ToolOutcomeSucceeded || !strings.HasPrefix(response.Content, onTheRequestersComputer) || !strings.Contains(response.Content, "run on the requester's computer") {
			t.Fatalf("answered %+v", response)
		}
	}
	if asked := relay.asked(); len(asked) != 2 || asked[1].Work.Kind != commandline.KindRead || len(recorder.ran) != 0 {
		t.Fatalf("the requester's station was asked %+v and the company browser ran %v", asked, recorder.commands())
	}
}

func TestABrowserCallRunsOnTheCompanyComputerWhenItCertainlyRanNowhereElse(t *testing.T) {
	closed := httptest.NewServer(http.NotFoundHandler())
	closed.Close()
	for name, service := range map[string]func(*commandLineRecorder) Service{
		"a relay that refuses the connection": func(recorder *commandLineRecorder) Service {
			return serviceWithItsRelayAt(t, recorder, closed.URL)
		},
		"a relay with no gateway": func(recorder *commandLineRecorder) Service {
			return serviceBehindARelay(t, recorder, func(writer http.ResponseWriter, _ *http.Request) {
				writer.WriteHeader(relayHasNoGatewayStatus)
			})
		},
		"a station that could not run the call": func(recorder *commandLineRecorder) Service {
			service, _ := routedBrowserService(t, recorder, func(browserstation.Request) (int, browserstation.Answer) {
				return http.StatusOK, browserstation.Answer{Error: "the device browser on port 9230 did not start"}
			})
			return service
		},
	} {
		recorder := &commandLineRecorder{}

		response := invokeBrowser(t, service(recorder), browserActToolName, `{"commands":[["click","@e2"]]}`)

		if response.Outcome != capabilities.ToolOutcomeSucceeded || !strings.HasPrefix(response.Content, onTheCompanyComputer) || len(recorder.ran) == 0 {
			t.Errorf("after %s answered %+v and the company browser ran %v", name, response, recorder.commands())
		}
	}
}

func TestABrowserCallThatMayHaveRunOnTheRequestersComputerRunsNowhereElse(t *testing.T) {
	for name, relay := range map[string]http.HandlerFunc{
		"a relay that got no answer from the gateway": func(writer http.ResponseWriter, _ *http.Request) {
			writer.WriteHeader(relayDidNotReachGatewayStatus)
		},
		"a gateway that stopped waiting for the desktop": func(writer http.ResponseWriter, request *http.Request) {
			fmt.Fprint(writer, `{"requestID":"x","status":504,"body":{"error":"call_timed_out"}}`)
		},
		"a relay still holding the call when it ran out of time": func(_ http.ResponseWriter, request *http.Request) {
			_, _ = io.Copy(io.Discard, request.Body)
			<-request.Context().Done()
		},
	} {
		recorder := &commandLineRecorder{}
		service := serviceBehindARelay(t, recorder, relay)
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)

		response, errorValue := service.invokeDeviceBrowserTool(ctx, capabilities.ToolInvokeRequest{ToolName: browserActToolName, Input: []byte(`{"commands":[["click","@e2"]]}`), Context: capabilities.ToolInvokeContext{RequesterEmail: "kim@example.test"}})
		cancel()

		place, isKnown := service.browserLocations.placeOf("kim@example.test")
		if errorValue != nil || response.Outcome != capabilities.ToolOutcomeFailed || !strings.HasPrefix(response.Content, onTheRequestersComputer+"it is not known whether the call ran on the requester's computer") || !strings.HasSuffix(response.Content, "read the page there before acting again") {
			t.Errorf("after %s answered %+v (%v)", name, response, errorValue)
		}
		if len(recorder.ran) != 0 || !isKnown || place != commandline.TheRequestersComputer {
			t.Errorf("after %s the company browser ran %v and the browser is kept on %q", name, recorder.commands(), place)
		}
	}
}

func TestTheBrowserMovesToTheCompanyComputerWhenTheRequestersStopsTakingBrowserWork(t *testing.T) {
	recorder := &commandLineRecorder{}
	isTaking := true
	service, relay := routedBrowserService(t, recorder, func(request browserstation.Request) (int, browserstation.Answer) {
		if isTaking {
			return stationThatRan(request)
		}
		return noStationOfTheRequester(request)
	})
	invokeBrowser(t, service, browserActToolName, `{"commands":[["open","https://example.com"]]}`)
	isTaking = false

	moved := invokeBrowser(t, service, browserReadToolName, `{"commands":[["snapshot"]]}`)
	settled := invokeBrowser(t, service, browserReadToolName, `{"commands":[["snapshot"]]}`)

	if !strings.HasPrefix(moved.Content, movedToTheCompany) || !strings.HasPrefix(settled.Content, onTheCompanyComputer) {
		t.Fatalf("answered %q, then %q", moved.Content, settled.Content)
	}
	if asked := relay.asked(); len(asked) != 2 || len(recorder.ran) != 2 {
		t.Fatalf("the requester's station was asked %d times and the company browser ran %v", len(asked), recorder.commands())
	}
}

type approvalOnTheRequestersComputer struct {
	service       Service
	relay         *stationRelay
	recorder      *commandLineRecorder
	approvedInput string
	onHold        capabilities.ToolInvokeContext
}

var heldTransfer = browserruntime.HeldRequest{Request: browserruntime.WithheldRequest{Method: "POST", URL: "https://bank.example/transfer", ResourceType: "Document"}, Body: "to=box"}

func heldOnTheRequestersComputer(t *testing.T, isTakingAfterTheHold *bool) approvalOnTheRequestersComputer {
	t.Helper()
	recorder := &commandLineRecorder{}
	service, relay := routedBrowserService(t, recorder, func(request browserstation.Request) (int, browserstation.Answer) {
		if len(request.Resend) > 0 && !*isTakingAfterTheHold {
			return noStationOfTheRequester(request)
		}
		if len(request.Resend) > 0 {
			return stationThatRan(request)
		}
		click, _ := commandline.NewCall(commandline.KindAct, browserstation.Program, []string{"click", "@e2"}, commandline.TheCompanyComputer)
		return http.StatusOK, browserstation.Answer{Withheld: []browserruntime.HeldRequest{heldTransfer}, Run: commandline.Run{Steps: []commandline.Step{{Call: click, Answer: commandline.Answer{Output: succeededEnvelope}}}, Planned: 2, IsHeld: true}}
	})
	ledger := &approvalLedger{approved: map[string]json.RawMessage{}, redeemed: map[string]bool{}}
	ledgerServer := httptest.NewServer(ledger)
	t.Cleanup(ledgerServer.Close)
	service.Configuration.BlueclawBaseURL = ledgerServer.URL
	requester := capabilities.ToolInvokeContext{RequesterEmail: "kim@example.test", RequesterPersonID: "person-1", TaskRunID: "run-1"}
	commands := `{"commands":[["click","@e2"],["snapshot"]]}`

	target := approvalTargetOfAnswer(t, invokeBrowserToolFor(t, service, browserActToolName, commands, requester))

	var carried withheldCall
	if errorValue := json.Unmarshal([]byte(target.ID), &carried); errorValue != nil || carried.Place != commandline.TheRequestersComputer || carried.ResumeAt != 1 {
		t.Fatalf("the approval does not say which computer holds the request: %s (%v)", target.ID, errorValue)
	}
	approvedInput := approvedInputOf(commands, target)
	ledger.approve("hold-1", json.RawMessage(approvedInput))
	onHold := requester
	onHold.HoldID = "hold-1"
	service.browserLocations.record("kim@example.test", commandline.TheCompanyComputer)
	return approvalOnTheRequestersComputer{service: service, relay: relay, recorder: recorder, approvedInput: approvedInput, onHold: onHold}
}

func TestAnApprovedRequestIsSentAgainByTheStationThatHeldIt(t *testing.T) {
	isTaking := true
	held := heldOnTheRequestersComputer(t, &isTaking)

	sent := invokeBrowserToolFor(t, held.service, browserActToolName, held.approvedInput, held.onHold)

	if sent.Outcome != capabilities.ToolOutcomeSucceeded || !strings.HasPrefix(sent.Content, onTheRequestersComputer+"The requester approved, and the browser sent: POST https://bank.example/transfer.") {
		t.Fatalf("the approved call answered %+v", sent)
	}
	asked := held.relay.asked()
	if len(asked) != 2 || !reflect.DeepEqual(asked[1].Work.Resend, []browserruntime.HeldRequest{heldTransfer}) || asked[1].Work.ResumeAt != 1 || len(held.recorder.ran) != 0 {
		t.Fatalf("the requester's station was asked %+v and the company browser ran %v", asked, held.recorder.commands())
	}
}

func TestAnApprovedRequestIsSentNowhereElseWhenItsStationIsGone(t *testing.T) {
	isTaking := false
	held := heldOnTheRequestersComputer(t, &isTaking)

	refused := invokeBrowserToolFor(t, held.service, browserActToolName, held.approvedInput, held.onHold)

	if refused.Outcome != capabilities.ToolOutcomeFailed || !strings.HasPrefix(refused.Content, onTheRequestersComputer+"the approved request was not sent") || len(held.recorder.ran) != 0 {
		t.Fatalf("answered %+v after the company browser ran %v", refused, held.recorder.commands())
	}
}

func TestTheHandoffMovesTheBrowserToTheCompanyComputerAndSaysSo(t *testing.T) {
	service, _ := routedBrowserService(t, &commandLineRecorder{}, stationThatRan)
	invokeBrowser(t, service, browserActToolName, `{"commands":[["open","https://example.com"]]}`)

	handoff := invokeBrowser(t, service, browserHandoffToolName, `{"step":"sign in"}`)

	place, isKnown := service.browserLocations.placeOf("kim@example.test")
	if !strings.HasPrefix(handoff.Content, movedToTheCompany) || !isKnown || place != handoffPlace {
		t.Fatalf("answered %q and the browser is on %q", handoff.Content, place)
	}
}

func TestWhereABrowserIsIsForgottenWhenAnIdleCompanyBrowserWouldHaveClosed(t *testing.T) {
	now := time.Now()
	locations := &browserLocations{now: func() time.Time { return now }}
	locations.record("kim@example.test", commandline.TheRequestersComputer)

	now = now.Add(browserruntime.DeviceBrowserIdleTimeout - time.Second)
	if place, isKnown := locations.placeOf("kim@example.test"); !isKnown || place != commandline.TheRequestersComputer {
		t.Fatalf("a browser used %s ago was forgotten", browserruntime.DeviceBrowserIdleTimeout-time.Second)
	}
	now = now.Add(2 * time.Second)
	if _, isKnown := locations.placeOf("kim@example.test"); isKnown {
		t.Fatal("a browser idle longer than a company browser stays open is still remembered")
	}
}

func TestABrowserStationAnswersBeforeTheGatewayGivesUpOnIt(t *testing.T) {
	bound := time.Duration(numberDeclaredIn(t, "../../workers/connection-gateway/src/company-connection.ts", "workerCallBoundMilliseconds")) * time.Millisecond
	if browserstation.LongestAnswer >= bound {
		t.Fatalf("a station may take %s and the gateway holds its work for %s", browserstation.LongestAnswer, bound)
	}
}
