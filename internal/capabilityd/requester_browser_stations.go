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

type browserStations interface {
	Answer(context.Context, browserstation.Request) (browserstation.Answer, error)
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
	document, errorValue := stations.service.handDesktopWorkToTheRelay(ctx, desktopWork{RequestID: request.RequestID, DesktopOwner: request.Requester, Needs: browserStationCapability, Work: work})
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
		return browserstation.Answer{}, desktopWorkNotRun{errors.New("the requester's browser station could not run the call: " + answer.Error)}
	}
	return answer, nil
}
