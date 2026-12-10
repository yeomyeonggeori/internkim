package admind

import (
	"sync"
	"sync/atomic"
)

type mailInbox struct {
	announcing sync.Mutex
	watchers   atomic.Int32
}

func (inbox *mailInbox) isWatched() bool {
	return inbox.watchers.Load() > 0
}

type mailInboxes struct {
	mutex   sync.Mutex
	byEmail map[string]*mailInbox
}

func (inboxes *mailInboxes) of(actorEmail string) *mailInbox {
	inboxes.mutex.Lock()
	defer inboxes.mutex.Unlock()
	if inboxes.byEmail == nil {
		inboxes.byEmail = map[string]*mailInbox{}
	}
	inbox, isHeld := inboxes.byEmail[actorEmail]
	if !isHeld {
		inbox = &mailInbox{}
		inboxes.byEmail[actorEmail] = inbox
	}
	return inbox
}
