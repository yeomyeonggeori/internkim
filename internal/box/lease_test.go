package box

import (
	"context"
	"errors"
	"slices"
	"testing"
	"time"
)

type standings struct{ downs, ups int }

func (recorded *standings) hooks() StandingHooks {
	return StandingHooks{
		StandDown: func() error { recorded.downs++; return nil },
		StandUp:   func() error { recorded.ups++; return nil },
	}
}

func aHolder(lease Lease, clock *time.Time, write func(context.Context, Session) error) *Heartbeat {
	heartbeat := &Heartbeat{Write: write, Now: func() time.Time { return *clock }}
	heartbeat.session = Session{Lease: &lease}
	heartbeat.lease = lease
	return heartbeat
}

func TestABoundedHolderStopsOnceItsLastAcceptedWriteWasSentLongerAgoThanTheLeaseAllowsAndStartsWhenAWriteIsAcceptedAgain(t *testing.T) {
	clock := time.Date(2026, 12, 9, 9, 0, 0, 0, time.UTC)
	isReachable := true
	heartbeat := aHolder(Lease{Epoch: 2, Transition: 5, IsBounded: true}, &clock, func(context.Context, Session) error {
		if !isReachable {
			return errors.New("the store is out of reach")
		}
		return nil
	})
	recorded := &standings{}

	heartbeat.writeOnce(context.Background())
	isReachable = false
	clock = clock.Add(StopAfterTheLastAcceptedSend)
	heartbeat.writeOnce(context.Background())
	heartbeat.standByTheLease(recorded.hooks())
	if recorded.downs != 0 {
		t.Fatal("the holder stopped while its last accepted write was still within the lease")
	}
	clock = clock.Add(time.Millisecond)
	heartbeat.standByTheLease(recorded.hooks())
	heartbeat.standByTheLease(recorded.hooks())
	if recorded.downs != 1 {
		t.Fatalf("a holder whose writes failed past the lease stood down %d times, want once", recorded.downs)
	}

	isReachable = true
	heartbeat.writeOnce(context.Background())
	heartbeat.standByTheLease(recorded.hooks())
	if recorded.ups != 1 {
		t.Fatalf("a holder whose write was accepted again stood up %d times, want once", recorded.ups)
	}
}

func TestTheLeaseRunsFromWhenTheAcceptedWriteWasSentNotFromWhenItWasAnswered(t *testing.T) {
	clock := time.Date(2026, 12, 9, 9, 0, 0, 0, time.UTC)
	heartbeat := aHolder(Lease{Epoch: 2, Transition: 5, IsBounded: true}, &clock, func(context.Context, Session) error {
		clock = clock.Add(4 * time.Second)
		return nil
	})
	recorded := &standings{}
	sentAt := clock

	heartbeat.writeOnce(context.Background())
	clock = sentAt.Add(StopAfterTheLastAcceptedSend + time.Millisecond)
	heartbeat.standByTheLease(recorded.hooks())

	if recorded.downs != 1 {
		t.Fatal("a holder counted its lease from the answer to a write, so it could still write after the store let a standby take over")
	}
}

func TestABoundedHolderStopsOnItsOwnClockWhileAWriteToTheStoreHangs(t *testing.T) {
	deadlines := make(chan time.Duration, 1)
	hanging := func(ctx context.Context, _ Session) error {
		deadline, hasDeadline := ctx.Deadline()
		if hasDeadline {
			select {
			case deadlines <- time.Until(deadline):
			default:
			}
		}
		<-ctx.Done()
		return ctx.Err()
	}
	stoodDown := make(chan struct{}, 1)
	heartbeat := &Heartbeat{Write: hanging}
	holding, stop := context.WithCancel(context.Background())
	defer heartbeat.Release()
	defer stop()

	heartbeat.Hold(holding, Session{Lease: &Lease{Epoch: 4, Transition: 2, IsBounded: true}}, StandingHooks{
		StandDown: func() error {
			select {
			case stoodDown <- struct{}{}:
			default:
			}
			return nil
		},
	})

	select {
	case <-stoodDown:
	case <-time.After(StopAfterTheLastAcceptedSend + 2*heartbeatTick):
		t.Fatal("a bounded holder kept its services running while its heartbeat hung, so a standby could take over beside it")
	}
	select {
	case left := <-deadlines:
		if left > HeartbeatEvery {
			t.Fatalf("a heartbeat may wait %s for the store, longer than the %s between heartbeats", left, HeartbeatEvery)
		}
	case <-time.After(time.Second):
		t.Fatal("a heartbeat write was given no deadline")
	}
}

func TestAnUnboundedHolderNeverStopsItself(t *testing.T) {
	clock := time.Date(2026, 12, 9, 9, 0, 0, 0, time.UTC)
	heartbeat := aHolder(Lease{Epoch: 1, Transition: 0}, &clock, func(context.Context, Session) error {
		return errors.New("the store is out of reach")
	})
	recorded := &standings{}

	heartbeat.writeOnce(context.Background())
	clock = clock.Add(24 * time.Hour)
	heartbeat.standByTheLease(recorded.hooks())

	if recorded.downs != 0 {
		t.Fatal("a box no standby could take over from stopped its services")
	}
}

func TestAHolderThatRestartedStopsWhileBoundedUntilAWriteIsAccepted(t *testing.T) {
	clock := time.Date(2026, 12, 9, 9, 0, 0, 0, time.UTC)
	heartbeat := aHolder(Lease{Epoch: 3, Transition: 7, IsBounded: true}, &clock, func(context.Context, Session) error {
		return errors.New("the store is out of reach")
	})
	recorded := &standings{}

	heartbeat.standByTheLease(recorded.hooks())

	if recorded.downs != 1 {
		t.Fatal("a holder with no accepted write since it started kept serving a bounded lease")
	}
}

func TestAHolderAcknowledgesTheTransitionItWasGivenAndChecksInSoonUntilItHas(t *testing.T) {
	lease := Lease{Epoch: 1, Transition: 3, IsBounded: true}
	plane := &fakePlane{isClaimed: true, accessToken: "service.session.token", lease: &lease}
	daemon, places := daemonFor(t, plane, &installs{})
	plane.sealedModelKey = sealTo(t, identityOf(t, places), "sk-or-v1-sample")
	daemon.Heartbeat = &Heartbeat{Write: func(context.Context, Session) error { return nil }}
	defer daemon.Heartbeat.Release()

	waits := waitsOverSteps(t, daemon, 3)

	if !slices.Contains(plane.acknowledgments, 3) {
		t.Fatalf("the holder acknowledged %v, want the transition 3 it was given", plane.acknowledgments)
	}
	if waits[0] != acknowledgementCheckIn || waits[1] <= acknowledgementCheckIn {
		t.Fatalf("the holder waited %v, want a short wait until it has acknowledged and the usual one after", waits)
	}
}

func TestAStandbyAsksForTheCompanyOftenOnlyWhileAHolderCouldStop(t *testing.T) {
	if wait := untilTheNextAsk(LeaseClaim{Outcome: LeaseHolderWrites}, nil); wait != whileTheHolderWrites {
		t.Fatalf("a standby whose holder writes under a bounded lease asks again after %s", wait)
	}
	if wait := untilTheNextAsk(LeaseClaim{Outcome: LeaseUnbounded}, nil); wait != whileNothingToTake {
		t.Fatalf("a standby whose holder cannot be taken over from asks again after %s", wait)
	}
}

func TestAStandbyThatTakesTheCompanyWakesTheDaemon(t *testing.T) {
	plane := &fakePlane{isClaimed: true, accessToken: "standby.session.token", role: RoleStandby, leaseOutcome: LeaseTaken}
	daemon, places := daemonFor(t, plane, &installs{})
	plane.sealedModelKey = sealTo(t, identityOf(t, places), "sk-or-v1-sample")
	daemon.HolderWatch = &HolderWatch{}
	daemon.Woken = make(chan struct{}, 1)
	defer daemon.HolderWatch.end()

	runSteps(t, daemon, 1)

	select {
	case <-daemon.Woken:
	case <-time.After(5 * time.Second):
		t.Fatalf("a standby that took the company never woke its daemon; it asked %d times", plane.leaseAsks)
	}
}
