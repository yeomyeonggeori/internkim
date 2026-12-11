package capabilityd

import (
	"sync"
	"time"

	browserruntime "github.com/yeomyeonggeori/internkim/internal/browser"
	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

type browserPlace string

const (
	theCompanyComputer    browserPlace = "company"
	theRequestersComputer browserPlace = "requester"
)

var browserPlaceNames = map[browserPlace]string{
	theCompanyComputer:    "the company computer",
	theRequestersComputer: "the requester's computer",
}

type browserLocation struct {
	place     browserPlace
	idleUntil time.Time
}

type browserLocations struct {
	mutex       sync.Mutex
	now         func() time.Time
	byRequester map[string]browserLocation
}

type browserPlacement struct {
	place     browserPlace
	movedFrom browserPlace
}

func (locations *browserLocations) placeOf(requester string) (browserPlace, bool) {
	if locations == nil {
		return "", false
	}
	locations.mutex.Lock()
	defer locations.mutex.Unlock()
	location, isKnown := locations.byRequester[requester]
	if !isKnown || !location.idleUntil.After(locations.clock()) {
		delete(locations.byRequester, requester)
		return "", false
	}
	return location.place, true
}

func (locations *browserLocations) record(requester string, place browserPlace) {
	if locations == nil || requester == "" {
		return
	}
	locations.mutex.Lock()
	defer locations.mutex.Unlock()
	if locations.byRequester == nil {
		locations.byRequester = map[string]browserLocation{}
	}
	locations.byRequester[requester] = browserLocation{place: place, idleUntil: locations.clock().Add(browserruntime.DeviceBrowserIdleTimeout)}
}

func (locations *browserLocations) move(requester string, place browserPlace) browserPlacement {
	earlier, isKnown := locations.placeOf(requester)
	locations.record(requester, place)
	if !isKnown {
		return browserPlacement{place: place}
	}
	return browserPlacement{place: place, movedFrom: earlier}
}

func (locations *browserLocations) clock() time.Time {
	if locations.now == nil {
		return time.Now()
	}
	return locations.now()
}

func (placement browserPlacement) on(response capabilities.ToolInvokeResponse) capabilities.ToolInvokeResponse {
	if response.Content == "" {
		return response
	}
	response.Content = placement.line() + "\n\n" + response.Content
	return response
}

func (placement browserPlacement) line() string {
	if placement.movedFrom == "" || placement.movedFrom == placement.place {
		return "Browser on " + browserPlaceNames[placement.place] + "."
	}
	return "Browser on " + browserPlaceNames[placement.place] + ", moved from " + browserPlaceNames[placement.movedFrom] + ": the pages open there are not open here."
}
