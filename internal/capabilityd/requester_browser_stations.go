package capabilityd

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"

	"github.com/yeomyeonggeori/internkim/internal/browserstation"
)

const browserStationCapability = "browser-station"

var errMayHaveRun = errors.New("it is not known whether the call ran on the requester's computer")

type stationCouldNotRun struct {
	reason string
}

func (failure stationCouldNotRun) Error() string {
	return "the browser on the requester's computer could not run the call, so nothing was done: " + failure.reason
}

func isTheRequestersComputerAway(errorValue error) bool {
	return isDesktopWorkNotRun(errorValue) && !errors.Is(errorValue, errDesktopIsBusy)
}

func isCertainlyNotRun(errorValue error) bool {
	var failure stationCouldNotRun
	return errors.Is(errorValue, errDesktopIsBusy) || errors.As(errorValue, &failure)
}

type browserStations interface {
	Answer(context.Context, browserstation.Request) (browserstation.Answer, error)
}

type noBrowserStations struct{}

func (noBrowserStations) Answer(context.Context, browserstation.Request) (browserstation.Answer, error) {
	return browserstation.Answer{}, desktopWorkNotRun{errNoDesktopTookTheWork}
}

type relayedBrowserStations struct {
	service Service
}

func (stations relayedBrowserStations) Answer(ctx context.Context, request browserstation.Request) (browserstation.Answer, error) {
	request.RequestID = newWorkID()
	work, errorValue := json.Marshal(request)
	if errorValue != nil {
		return browserstation.Answer{}, desktopWorkNotRun{errorValue}
	}
	document, errorValue := stations.service.handDesktopWorkToTheRelay(ctx, desktopWork{RequestID: request.RequestID, DesktopOwner: request.Requester, Needs: browserStationCapability, IsAside: !request.RunsCommands(), Work: work})
	if isDesktopWorkNotRun(errorValue) {
		return browserstation.Answer{}, errorValue
	}
	if errorValue != nil {
		return browserstation.Answer{}, fmt.Errorf("%w: %v", errMayHaveRun, errorValue)
	}
	return stationAnswerOf(document, request.RequestID)
}

func stationAnswerOf(document json.RawMessage, requestID string) (browserstation.Answer, error) {
	var answer browserstation.Answer
	if errorValue := json.Unmarshal(document, &answer); errorValue != nil {
		return browserstation.Answer{}, fmt.Errorf("%w: the requester's browser station answered something other than a station answer: %v", errMayHaveRun, errorValue)
	}
	if answer.RequestID != requestID {
		return browserstation.Answer{}, fmt.Errorf("%w: the requester's browser station answered request %q when it was asked %q", errMayHaveRun, answer.RequestID, requestID)
	}
	if answer.Error != "" {
		return browserstation.Answer{}, stationCouldNotRun{answer.Error}
	}
	return answer, nil
}
