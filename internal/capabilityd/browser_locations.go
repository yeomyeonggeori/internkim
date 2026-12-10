package capabilityd

import (
	"sync"
	"time"

	browserruntime "github.com/yeomyeonggeori/internkim/internal/browser"
	"github.com/yeomyeonggeori/internkim/internal/capabilities"
	"github.com/yeomyeonggeori/internkim/internal/commandline"
)

type browserLocation struct {
	place     commandline.Place
	idleUntil time.Time
}

type browserLocations struct {
	mutex       sync.Mutex
	now         func() time.Time
	byRequester map[string]browserLocation
}

type browserPlacement struct {
	place     commandline.Place
	movedFrom commandline.Place
}

func (locations *browserLocations) placeOf(requester string) (commandline.Place, bool) {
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

func (locations *browserLocations) record(requester string, place commandline.Place) {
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

func (locations *browserLocations) move(requester string, place commandline.Place) browserPlacement {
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
		return "Browser on " + placement.place.Name() + "."
	}
	return "Browser on " + placement.place.Name() + ", moved from " + placement.movedFrom.Name() + ": the pages open there are not open here."
}
