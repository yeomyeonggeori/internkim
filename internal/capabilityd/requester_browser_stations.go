package capabilityd

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"

	"github.com/yeomyeonggeori/internkim/internal/browserstation"
)

const browserStationCapability = "browser-station"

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
		return browserstation.Answer{}, errorValue
	}
	document, errorValue := stations.service.handDesktopWorkToTheRelay(ctx, desktopWork{RequestID: request.RequestID, DesktopOwner: request.Requester, Needs: browserStationCapability, Work: work})
	if errorValue != nil {
		return browserstation.Answer{}, errorValue
	}
	return stationAnswerOf(document, request.RequestID)
}

func stationAnswerOf(document json.RawMessage, requestID string) (browserstation.Answer, error) {
	var answer browserstation.Answer
	if errorValue := json.Unmarshal(document, &answer); errorValue != nil {
		return browserstation.Answer{}, errors.New("the requester's browser station answered something other than a station answer: " + errorValue.Error())
	}
	if answer.RequestID != requestID {
		return browserstation.Answer{}, fmt.Errorf("the requester's browser station answered request %q when it was asked %q", answer.RequestID, requestID)
	}
	if answer.Error != "" {
		return browserstation.Answer{}, errors.New("the requester's browser station could not run the call: " + answer.Error)
	}
	return answer, nil
}

func isTakenByNoStation(errorValue error) bool {
	return errors.Is(errorValue, errNoDesktopTookTheWork) || errors.Is(errorValue, errDesktopUnavailableOnThisHost)
}
