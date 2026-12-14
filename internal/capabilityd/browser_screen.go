package capabilityd

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"

	browserruntime "github.com/yeomyeonggeori/internkim/internal/browser"
	"github.com/yeomyeonggeori/internkim/internal/browserstation"
	"github.com/yeomyeonggeori/internkim/internal/capabilities"
	"github.com/yeomyeonggeori/internkim/internal/commandline"
)

const browserScreenPath = "/v1/browser-screen/"

const longestTakingOver = 30 * time.Second

var (
	errNoBrowserToShow     = errors.New("internkim has no browser open for this person now")
	errAboutToBeHandedOver = errors.New("internkim is about to hand this browser over; its message in the conversation opens it")
	errStillBusyWithACall  = errors.New("internkim is still in the middle of something in this browser; try again in a moment")
)

type browserScreenRequest struct {
	RequesterEmail string       `json:"requesterEmail"`
	Place          browserPlace `json:"place,omitempty"`
	ScreenURL      string       `json:"screenURL,omitempty"`
}

type browserScreenAnswer struct {
	Place     browserPlace `json:"place,omitempty"`
	HandoffID string       `json:"handoffID,omitempty"`
}

type screenAnswerer func(context.Context, browserScreenRequest) (browserScreenAnswer, error)

func answeringAboutAScreen(answer screenAnswerer) http.HandlerFunc {
	return func(writer http.ResponseWriter, request *http.Request) {
		var asked browserScreenRequest
		if errorValue := json.NewDecoder(request.Body).Decode(&asked); errorValue != nil {
			writeScreenAnswer(writer, http.StatusBadRequest, map[string]string{"error": errorValue.Error()})
			return
		}
		asked.RequesterEmail = strings.ToLower(strings.TrimSpace(asked.RequesterEmail))
		if asked.RequesterEmail == "" {
			writeScreenAnswer(writer, http.StatusBadRequest, map[string]string{"error": "a browser is shown to the person it was opened for, and none was named"})
			return
		}
		answered, errorValue := answer(request.Context(), asked)
		if errorValue != nil {
			writeScreenAnswer(writer, screenRefusalStatus(errorValue), map[string]string{"error": errorValue.Error()})
			return
		}
		writeScreenAnswer(writer, http.StatusOK, answered)
	}
}

func screenRefusalStatus(errorValue error) int {
	if errors.Is(errorValue, errNoBrowserToShow) || errors.Is(errorValue, browserstation.ErrNoBrowserOpen) {
		return http.StatusNotFound
	}
	return http.StatusBadGateway
}

func writeScreenAnswer(writer http.ResponseWriter, status int, answer any) {
	writer.Header().Set("Content-Type", "application/json")
	writer.WriteHeader(status)
	_ = json.NewEncoder(writer).Encode(answer)
}

func (service Service) lookForABrowser(_ context.Context, asked browserScreenRequest) (browserScreenAnswer, error) {
	if open, isOpen := service.browserHandoffs.openFor(asked.RequesterEmail); isOpen {
		switch status := service.handoffStatusNow(open); {
		case status.Status == relayHandoffWaiting:
			return browserScreenAnswer{Place: open.place}, nil
		case !status.hasEnded():
			return browserScreenAnswer{Place: open.place, HandoffID: open.handoffID}, nil
		}
		service.letGoOfTheBrowser(open)
	}
	location, isKnown := service.browserLocations.locationOf(asked.RequesterEmail)
	if !isKnown {
		return browserScreenAnswer{}, errNoBrowserToShow
	}
	return browserScreenAnswer{Place: location.place}, nil
}

func (service Service) showTheBrowser(ctx context.Context, asked browserScreenRequest) (browserScreenAnswer, error) {
	_, errorValue := service.pageAt(ctx, asked.Place, browserstation.Request{Requester: asked.RequesterEmail, Kind: browserstation.KindShowScreen, ScreenURL: asked.ScreenURL})
	return browserScreenAnswer{Place: asked.Place}, errorValue
}

func (service Service) takeTheBrowserOver(ctx context.Context, asked browserScreenRequest) (browserScreenAnswer, error) {
	defer service.browserHandoffs.openOneAtATime(asked.RequesterEmail)()
	found, errorValue := service.lookForABrowser(ctx, asked)
	if errorValue != nil || found.HandoffID != "" {
		return found, errorValue
	}
	if service.browserHandoffs.isHandedOver(asked.RequesterEmail) {
		return browserScreenAnswer{}, errAboutToBeHandedOver
	}
	taking, giveUp := context.WithTimeout(ctx, longestTakingOver)
	defer giveUp()
	begun := service.browserHandoffs.beginTakeover(asked.RequesterEmail, found.Place, time.Now().Add(browserHandoffLifetime+browserruntime.DeviceBrowserIdleTimeout))
	handoff, _, errorValue := service.openAHandoff(taking, openHandoff{requester: asked.RequesterEmail, takeover: begun})
	if errorValue != nil {
		service.browserHandoffs.forgetTakeover(asked.RequesterEmail, begun)
		close(begun.ended)
		if taking.Err() != nil {
			return browserScreenAnswer{}, errStillBusyWithACall
		}
		return browserScreenAnswer{}, errorValue
	}
	return browserScreenAnswer{Place: handoff.place, HandoffID: handoff.handoffID}, nil
}

const (
	handedBackMessage = "The requester took this browser, used it themselves and has handed it back. " +
		"The page and the refs you read before no longer hold; go on from what it shows now."
	nothingRanMessage          = "Nothing in this call was run. "
	stillInTheirHandsMessage   = "The requester still has this browser in their own hands, so nothing more was done in it."
	pageNotReadAfterwardPrefix = "The page could not be read: "
)

func (service Service) answerOnceHandedBack(ctx context.Context, request capabilities.ToolInvokeRequest, taken *takeover, done string) capabilities.ToolInvokeResponse {
	placement := browserPlacement{place: taken.place}
	if done == "" {
		done = nothingRanMessage
	} else {
		done += "\n\n"
	}
	select {
	case <-taken.ended:
	case <-ctx.Done():
		return placement.on(deviceBrowserFailedResponse(request.ToolName, done+stillInTheirHandsMessage))
	}
	requester := requesterKeyOf(request.Context)
	service.browserHandoffs.forgetTakeover(requester, taken)
	return placement.on(deviceBrowserFailedResponse(request.ToolName, done+handedBackMessage+"\n\n"+service.whatThePageShows(ctx, requester, taken.place)))
}

func (service Service) whatThePageShows(ctx context.Context, requester string, place browserPlace) string {
	answer, errorValue := service.stationsAt(place).Answer(ctx, browserstation.Request{Requester: requester, Kind: commandline.KindRead, Commands: [][]string{{"snapshot"}}})
	if errorValue != nil {
		return pageNotReadAfterwardPrefix + errorValue.Error()
	}
	if answer.Run.Interruption != nil {
		return answer.Run.Report(answer.Run.Interruption.Error())
	}
	return answer.Run.Output()
}
