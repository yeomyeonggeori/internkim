package browserstation

import (
	"context"
	"errors"
	"strings"
	"sync"
	"time"
)

var ErrInTheRequestersHands = errors.New("the requester took this browser into their own hands, so this command and the ones after it were not run")

const (
	longestWaitForCalls = 15 * time.Second
	callsPollInterval   = 20 * time.Millisecond
)

type Desks struct {
	mutex       sync.Mutex
	byRequester map[string]*desk
}

type desk struct {
	calls sync.RWMutex
	turn  sync.Mutex
	mutex sync.Mutex

	timesTaken int
	watchers   map[*watcher]struct{}
	frames     frameCorners
}

type watcher struct {
	tell func(ctx context.Context, message []byte) error
}

func (desks *Desks) of(requester string) *desk {
	if desks == nil {
		return newDesk()
	}
	key := strings.ToLower(strings.TrimSpace(requester))
	desks.mutex.Lock()
	defer desks.mutex.Unlock()
	if known, isKnown := desks.byRequester[key]; isKnown {
		return known
	}
	if desks.byRequester == nil {
		desks.byRequester = map[string]*desk{}
	}
	opened := newDesk()
	desks.byRequester[key] = opened
	return opened
}

func newDesk() *desk {
	return &desk{frames: frameCorners{current: &box{}}}
}

func (desk *desk) beginACall() func() {
	desk.calls.RLock()
	return desk.calls.RUnlock
}

func (desk *desk) takeATurn(timesTakenBefore int) (func(), error) {
	desk.turn.Lock()
	if desk.timesTakenSoFar() != timesTakenBefore {
		desk.turn.Unlock()
		return nil, ErrInTheRequestersHands
	}
	return desk.turn.Unlock, nil
}

func (desk *desk) handOver(ctx context.Context) {
	desk.interruptTheCallsUnderWay()
	waiting, stopWaiting := context.WithTimeout(ctx, longestWaitForCalls)
	defer stopWaiting()
	desk.waitForTheInterruptedCalls(waiting)
}

func (desk *desk) interruptTheCallsUnderWay() {
	desk.mutex.Lock()
	defer desk.mutex.Unlock()
	desk.timesTaken++
}

func (desk *desk) waitForTheInterruptedCalls(ctx context.Context) {
	for !desk.calls.TryLock() {
		select {
		case <-ctx.Done():
			return
		case <-time.After(callsPollInterval):
		}
	}
	desk.calls.Unlock()
}

func (desk *desk) timesTakenSoFar() int {
	desk.mutex.Lock()
	defer desk.mutex.Unlock()
	return desk.timesTaken
}

func (desk *desk) letWatch(joining *watcher) func() {
	desk.mutex.Lock()
	defer desk.mutex.Unlock()
	if desk.watchers == nil {
		desk.watchers = map[*watcher]struct{}{}
	}
	desk.watchers[joining] = struct{}{}
	return func() {
		desk.mutex.Lock()
		defer desk.mutex.Unlock()
		delete(desk.watchers, joining)
	}
}

func (desk *desk) watching() []*watcher {
	desk.mutex.Lock()
	defer desk.mutex.Unlock()
	watching := []*watcher{}
	for joined := range desk.watchers {
		watching = append(watching, joined)
	}
	return watching
}
