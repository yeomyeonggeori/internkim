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
			body, _ = json.Marshal(map[string]string{"error": "no desktop took it", "reason": answer.Error})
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
	service.browserHandoffs = &browserHandoffs{}
	service.browserLocations = &browserLocations{}
	service.requesterBrowserStations = relayedStations{service: service, capability: browserStationCapability}
	return service
}

func noStationOfTheRequester(browserstation.Request) (int, browserstation.Answer) {
	return http.StatusServiceUnavailable, browserstation.Answer{}
}

func stationThatRan(request browserstation.Request) (int, browserstation.Answer) {
	calls, _ := commandline.NewCalls(request.Kind, browserstation.Program, request.Commands)
	steps := []commandline.Step{}
	for _, call := range calls {
		steps = append(steps, commandline.Step{Call: call, Answer: commandline.Answer{Output: `{"success":true,"data":{"title":"run on the requester's computer"},"error":null}`}})
	}
	return http.StatusOK, browserstation.Answer{Run: commandline.Run{Steps: steps, Planned: len(calls)}}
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

		location, _ := service.browserLocations.locationOf("kim@example.test")
		if errorValue != nil || response.Outcome != capabilities.ToolOutcomeFailed || !strings.HasPrefix(response.Content, onTheRequestersComputer+"it is not known whether the call ran on the requester's computer") || !strings.HasSuffix(response.Content, "read the page there before acting again") {
			t.Errorf("after %s answered %+v (%v)", name, response, errorValue)
		}
		if len(recorder.ran) != 0 || location.place != theRequestersComputer {
			t.Errorf("after %s the company browser ran %v and the browser is kept on %q", name, recorder.commands(), location.place)
		}
	}
}

func TestARequestersComputerThatIsThereButDidNothingSaysWhyAndTheBrowserStays(t *testing.T) {
	for reason, station := range map[string]requestersStation{
		"the device browser on port 9230 did not start": func(browserstation.Request) (int, browserstation.Answer) {
			return http.StatusOK, browserstation.Answer{Error: "the device browser on port 9230 did not start"}
		},
		"busy with other work": func(browserstation.Request) (int, browserstation.Answer) {
			return http.StatusServiceUnavailable, browserstation.Answer{Error: desktopIsBusyReason}
		},
	} {
		recorder := &commandLineRecorder{}
		service, _ := routedBrowserService(t, recorder, station)

		response := invokeBrowser(t, service, browserActToolName, `{"commands":[["open","https://example.com"]]}`)

		if response.Outcome != capabilities.ToolOutcomeFailed || !strings.HasPrefix(response.Content, onTheRequestersComputer) || !strings.Contains(response.Content, reason) || len(recorder.ran) != 0 {
			t.Errorf("expected %q and nothing run, answered %+v and the company browser ran %v", reason, response, recorder.commands())
		}
	}
}

type switchedStation struct {
	isConnected bool
}

func (station *switchedStation) answer(request browserstation.Request) (int, browserstation.Answer) {
	if station.isConnected {
		return stationThatRan(request)
	}
	return noStationOfTheRequester(request)
}

const (
	openAPage    = `{"commands":[["open","https://example.com"]]}`
	readThatPage = `{"commands":[["snapshot"]]}`
)

func TestAPageLeftOnAComputerThatWentAwayIsSaidToBeThereAndOpensAgainOnTheCompanys(t *testing.T) {
	recorder := &commandLineRecorder{}
	station := &switchedStation{isConnected: true}
	service, _ := routedBrowserService(t, recorder, station.answer)
	invokeBrowser(t, service, browserActToolName, openAPage)
	station.isConnected = false

	outOfReach := invokeBrowser(t, service, browserReadToolName, readThatPage)
	ranBeforeItWasOpenedAgain := len(recorder.ran)
	opened := invokeBrowser(t, service, browserActToolName, openAPage)

	if outOfReach.Outcome != capabilities.ToolOutcomeFailed || !strings.Contains(outOfReach.Content, pageOutOfReachMessage) || ranBeforeItWasOpenedAgain != 0 {
		t.Fatalf("answered %+v after the company browser ran %d commands", outOfReach, ranBeforeItWasOpenedAgain)
	}
	if opened.Outcome != capabilities.ToolOutcomeSucceeded || !strings.HasPrefix(opened.Content, onTheCompanyComputer) {
		t.Fatalf("answered %+v", opened)
	}
}

func TestANewAddressOpensOnTheRequestersComputerOnceItIsBackUnlessTheySignedInOnTheCompanys(t *testing.T) {
	for name, isSignedIn := range map[string]bool{"nothing signed in": false, "signed in by hand-over": true} {
		station := &switchedStation{}
		service, _ := routedBrowserService(t, &commandLineRecorder{}, station.answer)
		invokeBrowser(t, service, browserActToolName, openAPage)
		if isSignedIn {
			service.browserLocations.pin("kim@example.test", theCompanyComputer)
		}
		station.isConnected = true

		continued := invokeBrowser(t, service, browserReadToolName, readThatPage)
		opened := invokeBrowser(t, service, browserActToolName, openAPage)

		if !strings.HasPrefix(continued.Content, onTheCompanyComputer) {
			t.Errorf("%s: a page open on the company computer was looked for elsewhere: %q", name, continued.Content)
		}
		if isOnTheCompanys := strings.HasPrefix(opened.Content, onTheCompanyComputer); isOnTheCompanys != isSignedIn {
			t.Errorf("%s: a new address was answered %q", name, opened.Content)
		}
	}
}

func TestAPageOnTheRequestersComputerIsHandedOverThere(t *testing.T) {
	handedOver := []browserstation.Request{}
	service, _ := routedBrowserService(t, &commandLineRecorder{}, func(request browserstation.Request) (int, browserstation.Answer) {
		if request.Kind != browserstation.KindHandOver {
			return stationThatRan(request)
		}
		handedOver = append(handedOver, request)
		return http.StatusOK, browserstation.Answer{Page: &browserstation.Page{URL: "https://portal.example.com/login"}}
	})
	invokeBrowser(t, service, browserActToolName, openAPage)

	invokeBrowserIn(t, service, "conversation-1", browserHandoffToolName, `{"because":"sign_in","step":"sign in"}`)

	location, _ := service.browserLocations.locationOf("kim@example.test")
	if len(handedOver) != 1 || handedOver[0].HeldUntil.IsZero() || location.place != theRequestersComputer {
		t.Fatalf("the requester's station was asked to hand over %+v and the browser is on %q", handedOver, location.place)
	}
}

func TestAnAppTooOldToHandItsBrowserOverMovesTheWorkToTheCompanyComputer(t *testing.T) {
	recorder := &commandLineRecorder{}
	service, _ := routedBrowserService(t, recorder, func(request browserstation.Request) (int, browserstation.Answer) {
		if request.Kind != browserstation.KindHandOver {
			return stationThatRan(request)
		}
		return http.StatusOK, browserstation.Answer{Refusal: "commands is empty"}
	})
	invokeBrowser(t, service, browserActToolName, openAPage)

	refused := invokeBrowserIn(t, service, "conversation-1", browserHandoffToolName, `{"because":"sign_in","step":"sign in"}`)
	opened := invokeBrowser(t, service, browserActToolName, openAPage)

	if !strings.Contains(refused.Content, appTooOldToHandOverMessage) || !strings.HasPrefix(opened.Content, onTheCompanyComputer) {
		t.Fatalf("answered %q, then %q", refused.Content, opened.Content)
	}
}

func TestWhereABrowserIsIsForgottenWhenAnIdleCompanyBrowserWouldHaveClosed(t *testing.T) {
	now := time.Now()
	locations := &browserLocations{now: func() time.Time { return now }}
	locations.record("kim@example.test", theRequestersComputer)

	now = now.Add(browserruntime.DeviceBrowserIdleTimeout - time.Second)
	if location, isKnown := locations.locationOf("kim@example.test"); !isKnown || location.place != theRequestersComputer {
		t.Fatalf("a browser used %s ago was forgotten", browserruntime.DeviceBrowserIdleTimeout-time.Second)
	}
	now = now.Add(2 * time.Second)
	if _, isKnown := locations.locationOf("kim@example.test"); isKnown {
		t.Fatal("a browser idle longer than a company browser stays open is still remembered")
	}
}

func TestABrowserStationAnswersBeforeTheGatewayGivesUpOnIt(t *testing.T) {
	gateway := "../../workers/connection-gateway/src/company-connection.ts"
	bound := time.Duration(numberDeclaredIn(t, gateway, "workerCallBoundMilliseconds")) * time.Millisecond
	waitForRoom := time.Duration(numberDeclaredIn(t, gateway, "busyDesktopHoldMilliseconds")) * time.Millisecond
	if waitForRoom+browserstation.LongestAnswer >= bound {
		t.Fatalf("work may wait %s for room and then take %s, and the gateway holds it for %s", waitForRoom, browserstation.LongestAnswer, bound)
	}
}

func TestABrowserCallMayWaitOutATakeoverAndStillReadThePage(t *testing.T) {
	for _, toolName := range []string{browserReadToolName, browserActToolName} {
		descriptor, isKnown := capabilityToolDescriptorFor(toolName)
		limit := time.Duration(descriptor.TimeoutSecond) * time.Second
		if needed := browserHandoffLifetime + handoffWatchInterval + browserstation.LongestAnswer; !isKnown || limit < needed {
			t.Fatalf("%s is cut off after %s, and a browser taken and handed back needs %s", toolName, limit, needed)
		}
	}
}

func TestTheGatewaySaysBusyInTheWordThisSideReads(t *testing.T) {
	source, errorValue := os.ReadFile("../../workers/connection-gateway/src/company-connection.ts")
	if errorValue != nil || !strings.Contains(string(source), "'no box had room for this work', '"+desktopIsBusyReason+"'") {
		t.Fatalf("the gateway does not say %q when a desktop has no room (%v)", desktopIsBusyReason, errorValue)
	}
}
