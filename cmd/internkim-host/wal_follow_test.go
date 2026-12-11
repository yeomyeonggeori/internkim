package main

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/box"
	"github.com/yeomyeonggeori/internkim/internal/runtime/blueclaw"
)

func TestTheWALFollowerFollowsAgainSoonerThanAHolderStopsForTheLease(t *testing.T) {
	if followAgainAfter >= box.StopAfterTheLastAcceptedSend-box.HeartbeatEvery {
		t.Fatalf("the WAL follower follows again %s after a stream ends and a bounded holder stops %s after its last kept heartbeat, which leaves less than one heartbeat to start streaming again", followAgainAfter, box.StopAfterTheLastAcceptedSend)
	}
}

func TestTheSupervisorStartsAFollowerThatExitedSoonerThanAHolderStopsForTheLease(t *testing.T) {
	for _, service := range blueclaw.CompanyHostServices(blueclaw.LinuxCompanyHostLayout()) {
		if service.Name != blueclaw.CompanyHostWALFollowServiceName {
			continue
		}
		if restartsAfter := time.Duration(service.RestartAfterSeconds) * time.Second; restartsAfter >= box.StopAfterTheLastAcceptedSend-box.HeartbeatEvery {
			t.Fatalf("the supervisor starts the WAL follower %s after it exits and a bounded holder stops %s after its last kept heartbeat", restartsAfter, box.StopAfterTheLastAcceptedSend)
		}
		return
	}
	t.Fatalf("the company's services have no %s", blueclaw.CompanyHostWALFollowServiceName)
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
	third := <-attempts
	stop()

	for _, waited := range []time.Duration{second.Sub(first), third.Sub(second)} {
		if waited > followAgainAfter+time.Second {
			t.Fatalf("the follower waited %s to follow again after a failed stream", waited)
		}
	}
	if errorValue := <-stopped; !errors.Is(errorValue, context.Canceled) {
		t.Fatalf("the follower stopped with %v once it was asked to", errorValue)
	}
}
