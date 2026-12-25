package box

import (
	"context"
	"log"
	"sync"
	"time"
)

const (
	HeartbeatEvery               = 2 * time.Second
	StopAfterTheLastAcceptedSend = 5 * time.Second
	SlowestKeepThatCounts        = 8 * time.Second
	acknowledgementCheckIn       = 5 * time.Second
	heartbeatTick                = time.Second
)

type Lease struct {
	Epoch             int64  `json:"epoch"`
	Transition        int64  `json:"transition"`
	IsBounded         bool   `json:"isBounded"`
	QuietMilliseconds *int64 `json:"quietMilliseconds"`
}

type Heartbeat struct {
	LogKeepsUp  func(ctx context.Context) error
	IsRestoring func() bool
	Write       func(ctx context.Context, session Session) error
	Now         func() time.Time

	mutex              sync.Mutex
	session            Session
	lease              Lease
	sentAcknowledgment *int64
	lastAcceptedSentAt time.Time
	lastWriteOnRecord  time.Time
	hasStoodDown       bool
	stop               context.CancelFunc
	stopped            chan struct{}
}

type StandingHooks struct {
	StandDown func() error
	StandUp   func() error
}

func (heartbeat *Heartbeat) Hold(ctx context.Context, session Session, hooks StandingHooks) {
	if session.Lease == nil {
		return
	}
	heartbeat.mutex.Lock()
	defer heartbeat.mutex.Unlock()
	heartbeat.takeTheSession(session)
	if heartbeat.stop != nil {
		return
	}
	beating, stop := context.WithCancel(ctx)
	stopped := make(chan struct{})
	heartbeat.stop, heartbeat.stopped = stop, stopped
	go func() {
		defer close(stopped)
		heartbeat.beat(beating, hooks)
	}()
}

func (heartbeat *Heartbeat) takeTheSession(session Session) {
	if heartbeat.lease.Epoch != session.Lease.Epoch {
		heartbeat.lastAcceptedSentAt, heartbeat.lastWriteOnRecord = time.Time{}, time.Time{}
	}
	heartbeat.session, heartbeat.lease = session, *session.Lease
	heartbeat.lastWriteOnRecord = latest(heartbeat.lastWriteOnRecord, heartbeat.lastWriteShownBy(session))
}

func (heartbeat *Heartbeat) lastWriteShownBy(session Session) time.Time {
	if session.Lease.QuietMilliseconds == nil {
		return time.Time{}
	}
	askedAt := session.askedAt
	if askedAt.IsZero() {
		askedAt = heartbeat.now()
	}
	return askedAt.Add(-time.Duration(*session.Lease.QuietMilliseconds) * time.Millisecond)
}

func (heartbeat *Heartbeat) Release() {
	heartbeat.mutex.Lock()
	stop, stopped := heartbeat.stop, heartbeat.stopped
	heartbeat.stop, heartbeat.stopped = nil, nil
	heartbeat.lease, heartbeat.sentAcknowledgment, heartbeat.hasStoodDown = Lease{}, nil, false
	heartbeat.lastAcceptedSentAt, heartbeat.lastWriteOnRecord = time.Time{}, time.Time{}
	heartbeat.mutex.Unlock()
	if stop == nil {
		return
	}
	stop()
	<-stopped
}

func (heartbeat *Heartbeat) HeldEpoch() int64 {
	heartbeat.mutex.Lock()
	defer heartbeat.mutex.Unlock()
	return heartbeat.lease.Epoch
}

func (heartbeat *Heartbeat) Acknowledgment() *int64 {
	heartbeat.mutex.Lock()
	defer heartbeat.mutex.Unlock()
	if heartbeat.lease.Epoch == 0 {
		return nil
	}
	applied := heartbeat.lease.Transition
	heartbeat.sentAcknowledgment = &applied
	return &applied
}

func (heartbeat *Heartbeat) CheckWithin(usual time.Duration) time.Duration {
	if heartbeat.waitsToAcknowledge() {
		return min(usual, acknowledgementCheckIn)
	}
	return usual
}

func (heartbeat *Heartbeat) waitsToAcknowledge() bool {
	heartbeat.mutex.Lock()
	defer heartbeat.mutex.Unlock()
	return heartbeat.lease.Epoch != 0 && (heartbeat.sentAcknowledgment == nil || *heartbeat.sentAcknowledgment != heartbeat.lease.Transition)
}

func (heartbeat *Heartbeat) beat(ctx context.Context, hooks StandingHooks) {
	writing := make(chan struct{})
	go func() {
		defer close(writing)
		heartbeat.keepWriting(ctx)
	}()
	defer func() { <-writing }()
	for {
		heartbeat.standByTheLease(hooks)
		select {
		case <-ctx.Done():
			return
		case <-time.After(heartbeatTick):
		}
	}
}

func (heartbeat *Heartbeat) keepWriting(ctx context.Context) {
	ticker := time.NewTicker(HeartbeatEvery)
	defer ticker.Stop()
	for {
		heartbeat.writeOnce(ctx)
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

func (heartbeat *Heartbeat) writeOnce(ctx context.Context) {
	heartbeat.mutex.Lock()
	session := heartbeat.session
	heartbeat.mutex.Unlock()
	if errorValue := heartbeat.checkTheLog(ctx); errorValue != nil {
		if ctx.Err() == nil {
			log.Printf("this box wrote no heartbeat: the company's log does not keep up: %v", errorValue)
		}
		return
	}
	sentAt := heartbeat.now()
	writing, stopWriting := context.WithTimeout(ctx, HeartbeatEvery)
	defer stopWriting()
	if errorValue := heartbeat.Write(writing, session); errorValue != nil {
		if ctx.Err() == nil {
			log.Printf("this box wrote no heartbeat: the store did not accept it: %v", errorValue)
		}
		return
	}
	heartbeat.mutex.Lock()
	defer heartbeat.mutex.Unlock()
	if heartbeat.session.Lease != nil && session.Lease != nil && heartbeat.session.Lease.Epoch == session.Lease.Epoch {
		heartbeat.lastAcceptedSentAt = sentAt
	}
}

func (heartbeat *Heartbeat) checkTheLog(ctx context.Context) error {
	checking, stopChecking := context.WithTimeout(ctx, HeartbeatEvery)
	defer stopChecking()
	errorValue := heartbeat.LogKeepsUp(checking)
	if errorValue == nil || heartbeat.IsRestoring() {
		return nil
	}
	return errorValue
}

func (heartbeat *Heartbeat) standByTheLease(hooks StandingHooks) {
	mustStop, mustStart := heartbeat.whatTheLeaseAsks()
	if mustStop {
		log.Printf("the store has accepted none of this box's writes for %s, and another box could take the company, so this box stops its services", StopAfterTheLastAcceptedSend)
		heartbeat.noteStanding(run(hooks.StandDown), true)
	}
	if mustStart {
		log.Printf("the store accepts this box's heartbeat again and it still holds the company")
		heartbeat.noteStanding(run(hooks.StandUp), false)
	}
}

func (heartbeat *Heartbeat) whatTheLeaseAsks() (bool, bool) {
	heartbeat.mutex.Lock()
	defer heartbeat.mutex.Unlock()
	lastWrite := latest(heartbeat.lastAcceptedSentAt, heartbeat.lastWriteOnRecord)
	hasLapsed := heartbeat.lease.IsBounded && (lastWrite.IsZero() || heartbeat.now().Sub(lastWrite) > StopAfterTheLastAcceptedSend)
	return hasLapsed && !heartbeat.hasStoodDown, !hasLapsed && heartbeat.hasStoodDown
}

func (heartbeat *Heartbeat) noteStanding(errorValue error, hasStoodDown bool) {
	if errorValue != nil {
		log.Printf("changing whether this box's services run: %v; trying again in %s", errorValue, heartbeatTick)
		return
	}
	heartbeat.mutex.Lock()
	defer heartbeat.mutex.Unlock()
	heartbeat.hasStoodDown = hasStoodDown
}

func (heartbeat *Heartbeat) now() time.Time {
	if heartbeat.Now == nil {
		return time.Now()
	}
	return heartbeat.Now()
}

func latest(one, other time.Time) time.Time {
	if one.After(other) {
		return one
	}
	return other
}

func run(hook func() error) error {
	if hook == nil {
		return nil
	}
	return hook()
}
