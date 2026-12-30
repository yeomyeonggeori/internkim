package main

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/box"
	"github.com/yeomyeonggeori/internkim/internal/runtime/blueclaw"
	"github.com/yeomyeonggeori/internkim/internal/walstream"
)

func TestTheWALFollowerFollowsAgainSoonerThanAHolderStopsForTheLease(t *testing.T) {
	if followAgainAfter >= box.StopAfterTheLastAcceptedSend-box.HeartbeatEvery {
		t.Fatalf("the WAL follower follows again %s after a stream ends and a bounded holder stops %s after its last kept heartbeat, which leaves less than one heartbeat to start streaming again", followAgainAfter, box.StopAfterTheLastAcceptedSend)
	}
}

func TestTheSupervisorStartsAFollowerThatExitedSoonerThanAHolderStopsForTheLeaseAndNeverGivesUp(t *testing.T) {
	for _, service := range blueclaw.CompanyHostServices(blueclaw.LinuxCompanyHostLayout()) {
		if service.Name != blueclaw.CompanyHostWALFollowServiceName {
			continue
		}
		if restartsAfter := time.Duration(service.RestartAfterSeconds) * time.Second; restartsAfter >= box.StopAfterTheLastAcceptedSend-box.HeartbeatEvery {
			t.Fatalf("the supervisor starts the WAL follower %s after it exits and a bounded holder stops %s after its last kept heartbeat", restartsAfter, box.StopAfterTheLastAcceptedSend)
		}
	}
	for _, unit := range blueclaw.CompanyHostSystemdUnits(blueclaw.LinuxCompanyHostLayout()) {
		if unit.Name != blueclaw.CompanyHostWALFollowServiceName {
			continue
		}
		if !strings.Contains(unit.Contents, "\nStartLimitIntervalSec=0\n") {
			t.Fatalf("systemd stops starting the WAL follower once it exits five times in ten seconds, and it restarts every second:\n%s", unit.Contents)
		}
		return
	}
	t.Fatalf("the company's units have no %s", blueclaw.CompanyHostWALFollowServiceName)
}

func TestTheWALFollowerWaitsLongerOnlyAfterFailuresThatDoNotClearByThemselves(t *testing.T) {
	lasting := []error{
		fmt.Errorf("the kept WAL runs past this database: %w", walstream.ErrDatabaseOlderThanTheLog),
	}
	for _, failure := range lasting {
		again := followingAgain{}
		if wait := again.after(failure, false); wait != followAgainAfter {
			t.Errorf("after one failure of %v the follower waits %s, want %s", failure, wait, followAgainAfter)
		}
		if wait := again.after(failure, false); wait != 2*followAgainAfter {
			t.Errorf("after a second failure of %v in a row the follower waits %s, want %s", failure, wait, 2*followAgainAfter)
		}
		wait := time.Duration(0)
		for range 10 {
			wait = again.after(failure, false)
		}
		if wait != longestWaitToFollowAgain {
			t.Errorf("after twelve failures of %v the follower waits %s, want %s", failure, wait, longestWaitToFollowAgain)
		}
		if wait := again.after(failure, true); wait != followAgainAfter {
			t.Errorf("a stream that followed and then failed with %v waits %s, so a follower that worked is kept waiting", failure, wait)
		}
		if wait := again.after(failure, false); wait != followAgainAfter {
			t.Errorf("the first failure of %v after a stream that followed waits %s, want %s", failure, wait, followAgainAfter)
		}
	}
	for _, failure := range []error{
		errors.New("the company database ended the WAL stream"),
		errors.New("keeping the WAL piece: the central plane answered 400: \"exp\" claim timestamp check failed"),
	} {
		again := followingAgain{lastingWait: longestWaitToFollowAgain}
		if wait := again.after(failure, false); wait != followAgainAfter {
			t.Errorf("after %v the follower waits %s, so a store that is back is kept waiting past the lease", failure, wait)
		}
	}
}

func TestTheWALFollowerFollowsAgainInsideItsProcessAfterAStreamFails(t *testing.T) {
	following, stop := context.WithCancel(context.Background())
	attempts := make(chan time.Time, 3)
	stopped := make(chan error, 1)
	failuresLeft := 2
	go func() {
		stopped <- followAgainUntilStopped(following, func(attempt context.Context, _ func()) error {
			attempts <- time.Now()
			if failuresLeft == 0 {
				<-attempt.Done()
				return attempt.Err()
			}
			failuresLeft--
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
