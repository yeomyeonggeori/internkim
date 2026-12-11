package main

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/box"
)

func TestTheWALFollowerFollowsAgainSoonerThanAHolderStopsForTheLease(t *testing.T) {
	if followAgainAfter >= box.StopAfterTheLastAcceptedSend {
		t.Fatalf("the WAL follower follows again %s after it stops and a bounded holder stops %s after its last kept heartbeat, so every restart of the follower stops the company's services", followAgainAfter, box.StopAfterTheLastAcceptedSend)
	}
}

func TestTheWALFollowerFollowsAgainInsideItsProcessAfterAStreamFails(t *testing.T) {
	following, stop := context.WithCancel(context.Background())
	attempts := make(chan time.Time, 3)
	stopped := make(chan error, 1)
	go func() {
		stopped <- followAgainUntilStopped(following, func(context.Context) error {
			attempts <- time.Now()
			return errors.New("the company database ended the WAL stream")
		})
	}()

	first := <-attempts
	second := <-attempts
	stop()

	if waited := second.Sub(first); waited > followAgainAfter+time.Second {
		t.Fatalf("the follower waited %s to follow again after a failed stream", waited)
	}
	if errorValue := <-stopped; !errors.Is(errorValue, context.Canceled) {
		t.Fatalf("the follower stopped with %v once it was asked to", errorValue)
	}
}
