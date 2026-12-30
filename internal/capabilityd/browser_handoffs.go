package capabilityd

import (
	"strings"
	"sync"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

type openHandoff struct {
	handoffID    string
	requester    string
	place        browserPlace
	signInOrigin string
	because      string
	step         string
	app          string
	requirement  *secretRequirement
	redirect     *redirectRequirement
	cookieDigest string
	windowed     bool
	askedIn      askingPlace
	expiresAt    time.Time
	takeover     *takeover
}

type askingPlace struct {
	conversationID string
	replyTargetID  string
}

func askingPlaceOf(context capabilities.ToolInvokeContext) askingPlace {
	return askingPlace{conversationID: strings.TrimSpace(context.ConversationID), replyTargetID: strings.TrimSpace(context.ReplyTargetID)}
}

func (handoff openHandoff) title() string {
	if handoff.requirement != nil {
		return "the page where the requester enters " + handoff.requirement.Name
	}
	if handoff.redirect != nil {
		return "the page where the requester connects their account at " + handoff.redirect.Server
	}
	return firstNonEmpty(handoff.signInOrigin, handoff.app, "the requester's computer")
}

type takeover struct {
	place     browserPlace
	ended     chan struct{}
	toldUntil time.Time
}

const endedHandoffsKept = 64

type browserHandoffs struct {
	mutex       sync.Mutex
	byRequester map[string]openHandoff
	endedByID   map[string]openHandoff
	endedOrder  []string
	takeovers   map[string]*takeover
	opening     map[string]*sync.Mutex
}

func (handoffs *browserHandoffs) openOneAtATime(requester string) func() {
	handoffs.mutex.Lock()
	if handoffs.opening == nil {
		handoffs.opening = map[string]*sync.Mutex{}
	}
	opening, isKnown := handoffs.opening[requester]
	if !isKnown {
		opening = &sync.Mutex{}
		handoffs.opening[requester] = opening
	}
	handoffs.mutex.Unlock()
	opening.Lock()
	return opening.Unlock
}

func (handoffs *browserHandoffs) beginTakeover(requester string, place browserPlace, toldUntil time.Time) *takeover {
	begun := &takeover{place: place, ended: make(chan struct{}), toldUntil: toldUntil}
	handoffs.mutex.Lock()
	defer handoffs.mutex.Unlock()
	if handoffs.takeovers == nil {
		handoffs.takeovers = map[string]*takeover{}
	}
	handoffs.takeovers[requester] = begun
	return begun
}

func (handoffs *browserHandoffs) untoldTakeover(requester string) (*takeover, bool) {
	if handoffs == nil {
		return nil, false
	}
	handoffs.mutex.Lock()
	defer handoffs.mutex.Unlock()
	untold, isUntold := handoffs.takeovers[requester]
	if isUntold && time.Now().After(untold.toldUntil) {
		delete(handoffs.takeovers, requester)
		return nil, false
	}
	return untold, isUntold
}

func (handoffs *browserHandoffs) forgetTakeover(requester string, told *takeover) {
	handoffs.mutex.Lock()
	defer handoffs.mutex.Unlock()
	if handoffs.takeovers[requester] == told {
		delete(handoffs.takeovers, requester)
	}
}

func (handoffs *browserHandoffs) isHandedOver(requester string) bool {
	_, isOpen := handoffs.openFor(requester)
	return isOpen
}

func (handoffs *browserHandoffs) openFor(requester string) (openHandoff, bool) {
	if handoffs == nil {
		return openHandoff{}, false
	}
	handoffs.mutex.Lock()
	defer handoffs.mutex.Unlock()
	handoff, isOpen := handoffs.byRequester[requester]
	return handoff, isOpen
}

func (handoffs *browserHandoffs) open(handoff openHandoff) {
	handoffs.mutex.Lock()
	defer handoffs.mutex.Unlock()
	if handoffs.byRequester == nil {
		handoffs.byRequester = map[string]openHandoff{}
	}
	handoffs.byRequester[handoff.requester] = handoff
}

func (handoffs *browserHandoffs) end(requester string, handoffID string) (openHandoff, bool) {
	if handoffs == nil {
		return openHandoff{}, false
	}
	handoffs.mutex.Lock()
	defer handoffs.mutex.Unlock()
	handoff, isOpen := handoffs.byRequester[requester]
	if !isOpen || handoff.handoffID != handoffID {
		return openHandoff{}, false
	}
	delete(handoffs.byRequester, requester)
	if handoff.takeover != nil {
		close(handoff.takeover.ended)
	}
	handoffs.keepEnded(handoff)
	return handoff, true
}

func (handoffs *browserHandoffs) keepEnded(handoff openHandoff) {
	if handoffs.endedByID == nil {
		handoffs.endedByID = map[string]openHandoff{}
	}
	for len(handoffs.endedOrder) >= endedHandoffsKept {
		delete(handoffs.endedByID, handoffs.endedOrder[0])
		handoffs.endedOrder = handoffs.endedOrder[1:]
	}
	handoffs.endedByID[handoff.handoffID] = handoff
	handoffs.endedOrder = append(handoffs.endedOrder, handoff.handoffID)
}

func (handoffs *browserHandoffs) takeEnded(requester string, handoffID string) (openHandoff, bool) {
	if handoffs == nil {
		return openHandoff{}, false
	}
	handoffs.mutex.Lock()
	defer handoffs.mutex.Unlock()
	handoff, isKept := handoffs.endedByID[handoffID]
	if !isKept || handoff.requester != requester {
		return openHandoff{}, false
	}
	delete(handoffs.endedByID, handoffID)
	return handoff, true
}
