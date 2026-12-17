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
	theRequestersDesktop  browserPlace = "desktop"
	theSecretPage         browserPlace = "secret"
	theConnectionPage     browserPlace = "redirect"
)

var browserPlaceNames = map[browserPlace]string{
	theCompanyComputer:    "the company computer",
	theRequestersComputer: "the requester's computer",
}

type browserLocation struct {
	place     browserPlace
	isPinned  bool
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

func (locations *browserLocations) locationOf(requester string) (browserLocation, bool) {
	if locations == nil {
		return browserLocation{}, false
	}
	locations.mutex.Lock()
	defer locations.mutex.Unlock()
	location, isKnown := locations.byRequester[requester]
	if !isKnown || !location.idleUntil.After(locations.clock()) {
		delete(locations.byRequester, requester)
		return browserLocation{}, false
	}
	return location, true
}

func (locations *browserLocations) record(requester string, place browserPlace) {
	earlier, _ := locations.locationOf(requester)
	locations.keep(requester, browserLocation{place: place, isPinned: earlier.isPinned && earlier.place == place})
}

func (locations *browserLocations) pin(requester string, place browserPlace) {
	locations.keep(requester, browserLocation{place: place, isPinned: true})
}

func (locations *browserLocations) forget(requester string) {
	if locations == nil {
		return
	}
	locations.mutex.Lock()
	defer locations.mutex.Unlock()
	delete(locations.byRequester, requester)
}

func (locations *browserLocations) keep(requester string, location browserLocation) {
	if locations == nil || requester == "" {
		return
	}
	locations.mutex.Lock()
	defer locations.mutex.Unlock()
	if locations.byRequester == nil {
		locations.byRequester = map[string]browserLocation{}
	}
	location.idleUntil = locations.clock().Add(browserruntime.DeviceBrowserIdleTimeout)
	locations.byRequester[requester] = location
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
