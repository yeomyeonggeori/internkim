package box

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"sync"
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

func logKeepsUp(context.Context) error { return nil }

func neverRestoring() bool { return false }

func aHolder(lease Lease, clock *time.Time, write func(context.Context, Session) error) *Heartbeat {
	heartbeat := &Heartbeat{LogKeepsUp: logKeepsUp, IsRestoring: neverRestoring, Write: write, Now: func() time.Time { return *clock }}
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

func TestAHolderWritesNoHeartbeatWhileTheStoreHasNotKeptItsLogAndStopsOnceTheLeaseRunsOut(t *testing.T) {
	clock := time.Date(2026, 12, 11, 9, 0, 0, 0, time.UTC)
	written := 0
	heartbeat := aHolder(Lease{Epoch: 3, Transition: 4, IsBounded: true}, &clock, func(context.Context, Session) error {
		written++
		return nil
	})
	isLogKept := true
	heartbeat.LogKeepsUp = func(context.Context) error {
		if !isLogKept {
			return errors.New("the store refuses the box's WAL")
		}
		return nil
	}
	recorded := &standings{}

	heartbeat.writeOnce(context.Background())
	isLogKept = false
	clock = clock.Add(StopAfterTheLastAcceptedSend + time.Millisecond)
	heartbeat.writeOnce(context.Background())
	heartbeat.standByTheLease(recorded.hooks())

	if written != 1 {
		t.Fatalf("the holder wrote %d heartbeats, one of them while the store had not kept its log", written)
	}
	if recorded.downs != 1 {
		t.Fatal("a holder whose log the store did not keep ran its services past the lease, so another box could take the company beside it")
	}
}

func TestAHolderThatStoppedDuringAnUnfinishedTakeOverLeavesTheServicesForTheNextTakeOver(t *testing.T) {
	startedUp := 0
	daemon := Daemon{Places: Places{StateDirectoryPath: t.TempDir()}, StandUp: func() error { startedUp++; return nil }}

	if errorValue := daemon.standUpForTheLease(); errorValue != nil || startedUp != 0 {
		t.Fatalf("a holder whose take-over never finished started the company's services %d times (%v), serving a company it never finished restoring", startedUp, errorValue)
	}
	if errorValue := MarkInstalledCompany(daemon.Places.StateDirectoryPath, "7f000000-0000-0000-0000-0000000000f1"); errorValue != nil {
		t.Fatal(errorValue)
	}
	if errorValue := daemon.standUpForTheLease(); errorValue != nil || startedUp != 1 {
		t.Fatalf("a holder serving its installed company started its services %d times (%v) once its heartbeat was kept again", startedUp, errorValue)
	}
}

func TestABoxThatLostTheCompanyBeforeItWasInstalledStopsWhatItStartedForIt(t *testing.T) {
	root := t.TempDir()
	stoodDown := 0
	daemon := Daemon{
		Places:    Places{StateDirectoryPath: filepath.Join(root, "box"), ConnectionFilePath: filepath.Join(root, "current", "connection.json")},
		StandDown: func() error { stoodDown++; return nil },
	}
	if errorValue := daemon.stopServing("another box holds the company"); errorValue != nil || stoodDown != 0 {
		t.Fatalf("a box that never had the company stood down %d times (%v)", stoodDown, errorValue)
	}
	if errorValue := os.MkdirAll(filepath.Dir(daemon.Places.ConnectionFilePath), 0o700); errorValue != nil {
		t.Fatal(errorValue)
	}
	if errorValue := os.WriteFile(daemon.Places.ConnectionFilePath, []byte("{}"), 0o600); errorValue != nil {
		t.Fatal(errorValue)
	}

	if errorValue := daemon.stopServing("another box holds the company"); errorValue != nil || stoodDown != 1 {
		t.Fatalf("a box with the company's connection and no installed company, which another box now holds, stood down %d times (%v), so its WAL follower keeps following a database nobody serves", stoodDown, errorValue)
	}
}

func TestABoxRestoringTheCompanyHoldsItsLeaseBeforeItsFollowerStreams(t *testing.T) {
	clock := time.Date(2026, 12, 11, 9, 0, 0, 0, time.UTC)
	written := 0
	heartbeat := aHolder(Lease{Epoch: 3, Transition: 4, IsBounded: true}, &clock, func(context.Context, Session) error {
		written++
		return nil
	})
	heartbeat.LogKeepsUp = func(context.Context) error { return ErrLogNotFollowed }
	heartbeat.IsRestoring = func() bool { return true }
	recorded := &standings{}

	heartbeat.writeOnce(context.Background())
	clock = clock.Add(StopAfterTheLastAcceptedSend + time.Millisecond)
	heartbeat.writeOnce(context.Background())
	heartbeat.standByTheLease(recorded.hooks())

	if written != 2 || recorded.downs != 0 {
		t.Fatalf("a box whose take-over started the database before its follower streamed wrote %d heartbeats and stopped %d times, so the lease stopped the take-over it belongs to", written, recorded.downs)
	}
}

func TestTheLeaseRunsFromAfterTheLogWasCheckedSoASlowCheckLeavesTheWriteItsOwnTime(t *testing.T) {
	clock := time.Date(2026, 12, 11, 9, 0, 0, 0, time.UTC)
	heartbeat := aHolder(Lease{Epoch: 3, Transition: 4, IsBounded: true}, &clock, func(context.Context, Session) error { return nil })
	heartbeat.LogKeepsUp = func(context.Context) error {
		clock = clock.Add(HeartbeatEvery - time.Millisecond)
		return nil
	}
	recorded := &standings{}

	heartbeat.writeOnce(context.Background())
	clock = clock.Add(StopAfterTheLastAcceptedSend)
	heartbeat.standByTheLease(recorded.hooks())

	if recorded.downs != 0 {
		t.Fatal("a holder counted its lease from before it checked its log, so a slow check stopped a holder whose heartbeat was accepted")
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
	heartbeat := &Heartbeat{LogKeepsUp: logKeepsUp, IsRestoring: neverRestoring, Write: hanging}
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

func sessionShowing(lease Lease, askedAt time.Time, quiet time.Duration) Session {
	quietMilliseconds := quiet.Milliseconds()
	lease.QuietMilliseconds = &quietMilliseconds
	return Session{Lease: &lease, askedAt: askedAt}
}

func unreachable(context.Context, Session) error {
	return errors.New("the store is out of reach")
}

func TestAHolderThatRestartedStopsAtOnceOnlyWhenTheRecordSaysItWasQuietForTheLease(t *testing.T) {
	clock := time.Date(2026, 12, 9, 9, 0, 0, 0, time.UTC)
	lease := Lease{Epoch: 3, Transition: 7, IsBounded: true}
	quietTooLong, recentlyWritten := aHolder(Lease{}, &clock, unreachable), aHolder(Lease{}, &clock, unreachable)
	stoppedTooLate, keptServing := &standings{}, &standings{}

	quietTooLong.takeTheSession(sessionShowing(lease, clock, StopAfterTheLastAcceptedSend+time.Millisecond))
	recentlyWritten.takeTheSession(sessionShowing(lease, clock, time.Second))
	quietTooLong.standByTheLease(stoppedTooLate.hooks())
	recentlyWritten.standByTheLease(keptServing.hooks())

	if stoppedTooLate.downs != 1 {
		t.Fatal("a restarted holder the record shows quiet for longer than the lease kept serving a bounded lease")
	}
	if keptServing.downs != 0 {
		t.Fatal("a restarted holder whose heartbeat the record accepted a second ago stopped its services before its first write could land")
	}
	clock = clock.Add(StopAfterTheLastAcceptedSend - time.Second + time.Millisecond)
	recentlyWritten.standByTheLease(keptServing.hooks())
	if keptServing.downs != 1 {
		t.Fatal("a restarted holder whose writes all failed kept serving past the lease the record counts")
	}
}

func TestTheRecordNeverMovesAHoldersDeadlineLaterThanTheLastWriteItShowsPlusTheLease(t *testing.T) {
	asked := time.Date(2026, 12, 9, 9, 0, 0, 0, time.UTC)
	for _, answered := range []struct{ takes, quiet time.Duration }{{0, 0}, {0, 3 * time.Second}, {2 * time.Second, time.Second}, {4 * time.Second, 4 * time.Second}} {
		clock := asked.Add(answered.takes)
		heartbeat := aHolder(Lease{}, &clock, unreachable)
		recorded := &standings{}

		heartbeat.takeTheSession(sessionShowing(Lease{Epoch: 3, Transition: 7, IsBounded: true}, asked, answered.quiet))
		clock = asked.Add(-answered.quiet + StopAfterTheLastAcceptedSend + time.Millisecond)
		heartbeat.standByTheLease(recorded.hooks())

		if recorded.downs != 1 {
			t.Fatalf("a holder asked at %s and answered after %s, quiet for %s, still served past the record's deadline", asked, answered.takes, answered.quiet)
		}
	}
}

func TestAHolderCountsTheRecordsQuietFromWhenItSentTheSessionRequest(t *testing.T) {
	identity := freshTestIdentity(t)
	sentAt := time.Date(2026, 12, 9, 9, 0, 0, 0, time.UTC)
	var mutex sync.Mutex
	clock := sentAt
	now := func() time.Time {
		mutex.Lock()
		defer mutex.Unlock()
		return clock
	}
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, _ *http.Request) {
		mutex.Lock()
		clock = clock.Add(3 * time.Second)
		mutex.Unlock()
		writer.Write([]byte(`{"holdsTheCompany":true,"lease":{"epoch":3,"transition":7,"isBounded":true,"quietMilliseconds":1000}}`))
	}))
	defer server.Close()

	session, _, errorValue := Client{AppURL: server.URL, Now: now}.Session(context.Background(), identity, "", nil)

	if errorValue != nil {
		t.Fatal(errorValue)
	}
	if !session.askedAt.Equal(sentAt) || session.Lease == nil || session.Lease.QuietMilliseconds == nil || *session.Lease.QuietMilliseconds != 1000 {
		t.Fatalf("the session was asked at %s, want %s, with the lease %+v", session.askedAt, sentAt, session.Lease)
	}
}

func TestAHolderKeepsTheLatestWriteTheRecordShowedWithinAnEpochAndForgetsItInANewOne(t *testing.T) {
	clock := time.Date(2026, 12, 9, 9, 0, 0, 0, time.UTC)
	heartbeat := aHolder(Lease{}, &clock, unreachable)
	recorded := &standings{}
	lease := Lease{Epoch: 3, Transition: 7, IsBounded: true}

	heartbeat.takeTheSession(sessionShowing(lease, clock, 0))
	heartbeat.takeTheSession(sessionShowing(lease, clock, 4*time.Second))
	clock = clock.Add(StopAfterTheLastAcceptedSend)
	heartbeat.standByTheLease(recorded.hooks())
	if recorded.downs != 0 {
		t.Fatal("a later answer showing an older write moved the holder's deadline earlier")
	}

	lease.Epoch = 4
	heartbeat.takeTheSession(sessionShowing(lease, clock, StopAfterTheLastAcceptedSend+time.Millisecond))
	heartbeat.standByTheLease(recorded.hooks())
	if recorded.downs != 1 {
		t.Fatal("a holder carried the write the record showed under one epoch into the next")
	}
}

func TestAHolderGivenASessionWithNoAskedTimeCountsTheRecordsQuietFromWhenItHolds(t *testing.T) {
	clock := time.Date(2026, 12, 9, 9, 0, 0, 0, time.UTC)
	heartbeat := aHolder(Lease{}, &clock, unreachable)
	recorded := &standings{}

	heartbeat.takeTheSession(sessionShowing(Lease{Epoch: 3, Transition: 7, IsBounded: true}, time.Time{}, 4*time.Second))
	clock = clock.Add(time.Second + time.Millisecond)
	heartbeat.standByTheLease(recorded.hooks())

	if recorded.downs != 1 {
		t.Fatal("a holder counted the record's quiet from later than when it held the session")
	}
}

func TestAHolderTheRecordShowsNoQuietForStopsWhileBoundedUntilAWriteIsAccepted(t *testing.T) {
	clock := time.Date(2026, 12, 9, 9, 0, 0, 0, time.UTC)
	heartbeat := aHolder(Lease{}, &clock, unreachable)
	recorded := &standings{}

	heartbeat.takeTheSession(Session{Lease: &Lease{Epoch: 3, Transition: 7, IsBounded: true}, askedAt: clock})
	heartbeat.standByTheLease(recorded.hooks())

	if recorded.downs != 1 {
		t.Fatal("a holder whose record answered without the holder's quiet counted from a write nobody saw")
	}
}

func TestAHolderAcknowledgesTheTransitionItWasGivenAndChecksInSoonUntilItHas(t *testing.T) {
	lease := Lease{Epoch: 1, Transition: 3, IsBounded: true}
	plane := &fakePlane{isClaimed: true, accessToken: "service.session.token", lease: &lease}
	daemon, places := daemonFor(t, plane, &installs{})
	plane.sealedModelKey = sealTo(t, identityOf(t, places), "sk-or-v1-sample")
	daemon.Heartbeat = &Heartbeat{LogKeepsUp: logKeepsUp, IsRestoring: neverRestoring, Write: func(context.Context, Session) error { return nil }}
	defer daemon.Heartbeat.Release()

	waits := waitsOverSteps(t, daemon, 3)

	if !slices.Contains(plane.acknowledgments, 3) {
		t.Fatalf("the holder acknowledged %v, want the transition 3 it was given", plane.acknowledgments)
	}
	if waits[0] != acknowledgementCheckIn || waits[1] <= acknowledgementCheckIn {
		t.Fatalf("the holder waited %v, want a short wait until it has acknowledged and the usual one after", waits)
	}
}

func TestAFollowerAsksForTheCompanyWhenTheLeaseLapses(t *testing.T) {
	lapsesIn := func(milliseconds int64) *int64 { return &milliseconds }
	for _, asked := range []struct {
		told  string
		claim LeaseClaim
		want  time.Duration
	}{
		{"the holder writes and the lease lapses in 7.3s", LeaseClaim{Outcome: LeaseHolderWrites, LapsesInMilliseconds: lapsesIn(7300)}, 7300 * time.Millisecond},
		{"the holder writes, by a web that tells no lapse", LeaseClaim{Outcome: LeaseHolderWrites}, askingOften},
		{"the holder writes and the lease has just lapsed", LeaseClaim{Outcome: LeaseHolderWrites, LapsesInMilliseconds: lapsesIn(0)}, soonestAsk},
		{"the holder writes and the lease lapses in an hour", LeaseClaim{Outcome: LeaseHolderWrites, LapsesInMilliseconds: lapsesIn(3_600_000)}, longestWait},
		{"it is not ready, with the seeding lapse 49s away", LeaseClaim{Outcome: LeaseNotReady, LapsesInMilliseconds: lapsesIn(49_000)}, askingOften},
		{"it is not ready, with the seeding lapse 0.5s away", LeaseClaim{Outcome: LeaseNotReady, LapsesInMilliseconds: lapsesIn(500)}, 500 * time.Millisecond},
		{"the lease is unbounded", LeaseClaim{Outcome: LeaseUnbounded}, askingOften},
		{"the company keeps no backup", LeaseClaim{Outcome: "no_backup"}, askingOften},
		{"it is no follower", LeaseClaim{Outcome: LeaseNotAFollower}, longestWait},
	} {
		if wait := untilTheNextAsk(asked.claim, nil); wait != asked.want {
			t.Errorf("a follower told %s asks again after %s, want %s", asked.told, wait, asked.want)
		}
	}
	if wait := untilTheNextAsk(LeaseClaim{}, errors.New("the web did not answer")); wait != afterAFailedAsk {
		t.Errorf("a follower whose ask failed asks again after %s, want %s", wait, afterAFailedAsk)
	}
}

func TestAStandbyThatTakesTheCompanyWakesTheDaemon(t *testing.T) {
	plane := &fakePlane{isClaimed: true, accessToken: "standby.session.token", isFollower: true, leaseOutcome: LeaseTaken}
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
