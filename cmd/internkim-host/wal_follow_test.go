package main

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/box"
	"github.com/yeomyeonggeori/internkim/internal/offsite"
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
		fmt.Errorf("keeping the WAL piece: %w", &offsite.Refusal{StatusCode: http.StatusForbidden}),
		fmt.Errorf("the kept WAL runs past this database: %w", walstream.ErrDatabaseOlderThanTheLog),
	}
	for _, failure := range lasting {
		wait := followAgainAfter
		for range 10 {
			wait = untilTheNextAttempt(wait, failure)
		}
		if wait != longestWaitToFollowAgain {
			t.Errorf("after ten failures of %v the follower waits %s, want %s", failure, wait, longestWaitToFollowAgain)
		}
	}
	for _, failure := range []error{
		errors.New("the company database ended the WAL stream"),
		fmt.Errorf("keeping the WAL piece: %w", &offsite.Refusal{StatusCode: http.StatusBadGateway}),
	} {
		if wait := untilTheNextAttempt(longestWaitToFollowAgain, failure); wait != followAgainAfter {
			t.Errorf("after %v the follower waits %s, so a store that is back is kept waiting past the lease", failure, wait)
		}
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
