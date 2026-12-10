package walstream

import (
	"context"
	"errors"
	"fmt"
	"sync"

	"github.com/jackc/pglogrepl"
)

var errNotFollowing = errors.New("this box is not following the company database's WAL")

type Barrier struct {
	mutex       sync.Mutex
	isFollowing bool
	received    pglogrepl.LSN
	kept        pglogrepl.LSN
	ended       error
	changed     chan struct{}
}

func NewBarrier() *Barrier {
	return &Barrier{changed: make(chan struct{})}
}

func (barrier *Barrier) Wait(ctx context.Context) error {
	barrier.mutex.Lock()
	target := barrier.received
	for {
		if !barrier.isFollowing {
			ended := barrier.whyNotFollowing()
			barrier.mutex.Unlock()
			return ended
		}
		if barrier.kept >= target {
			barrier.mutex.Unlock()
			return nil
		}
		changed := barrier.changed
		barrier.mutex.Unlock()
		select {
		case <-changed:
		case <-ctx.Done():
			return fmt.Errorf("the WAL received up to %s was not kept in time: %w", target, ctx.Err())
		}
		barrier.mutex.Lock()
	}
}

func (barrier *Barrier) whyNotFollowing() error {
	if barrier.ended == nil {
		return errNotFollowing
	}
	return barrier.ended
}

func (barrier *Barrier) follow(start pglogrepl.LSN) {
	if barrier == nil {
		return
	}
	barrier.mutex.Lock()
	defer barrier.mutex.Unlock()
	barrier.isFollowing, barrier.received, barrier.kept, barrier.ended = true, start, start, nil
	barrier.announce()
}

func (barrier *Barrier) receive(through pglogrepl.LSN) {
	if barrier == nil {
		return
	}
	barrier.mutex.Lock()
	defer barrier.mutex.Unlock()
	barrier.received = through
}

func (barrier *Barrier) keep(through pglogrepl.LSN) {
	if barrier == nil {
		return
	}
	barrier.mutex.Lock()
	defer barrier.mutex.Unlock()
	barrier.kept = through
	barrier.announce()
}

func (barrier *Barrier) end(reason error) {
	if barrier == nil {
		return
	}
	barrier.mutex.Lock()
	defer barrier.mutex.Unlock()
	barrier.isFollowing, barrier.ended = false, fmt.Errorf("%w: %w", errNotFollowing, reason)
	barrier.announce()
}

func (barrier *Barrier) announce() {
	close(barrier.changed)
	barrier.changed = make(chan struct{})
}
