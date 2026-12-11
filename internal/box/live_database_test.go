package box

import (
	"context"
	"slices"
	"testing"
)

type liveDatabaseCalls struct {
	calls []string
}

func (recorded *liveDatabaseCalls) wire(daemon *Daemon) {
	daemon.KeepTheDatabaseLive = func(context.Context, Session, Keyring) { recorded.calls = append(recorded.calls, "keep") }
	daemon.StopKeepingItLive = func() { recorded.calls = append(recorded.calls, "stop") }
	daemon.ForgetTheLiveDatabase = func() error {
		recorded.calls = append(recorded.calls, "forget")
		return nil
	}
	daemon.TakeOver = func(context.Context, Session, Keyring) error {
		recorded.calls = append(recorded.calls, "take over")
		return ErrTakeOverUnderway
	}
}

func TestAStandbyKeepsTheDatabaseLiveAndStopsBeforeItTakesTheCompanyOver(t *testing.T) {
	plane := &fakePlane{isClaimed: true, accessToken: "standby.session.token", isFollower: true}
	daemon, places := daemonFor(t, plane, &installs{})
	plane.sealedModelKey = sealTo(t, identityOf(t, places), "sk-or-v1-sample")
	recorded := &liveDatabaseCalls{}
	recorded.wire(&daemon)

	runSteps(t, daemon, 2)
	plane.isFollower = false
	runSteps(t, daemon, 1)

	wanted := []string{"keep", "keep", "stop", "take over"}
	if !slices.Equal(recorded.calls, wanted) {
		t.Fatalf("the box did %v, want %v: the take-over promotes the live copy, so keeping it stops and the copy is kept, never forgotten", recorded.calls, wanted)
	}
}

func TestAServingBoxForgetsALiveCopyItNoLongerNeeds(t *testing.T) {
	plane := &fakePlane{isClaimed: true, accessToken: "service.session.token"}
	recorded := &installs{}
	daemon, places := daemonFor(t, plane, recorded)
	plane.sealedModelKey = sealTo(t, identityOf(t, places), "sk-or-v1-sample")
	calls := &liveDatabaseCalls{}
	calls.wire(&daemon)
	daemon.TakeOver = nil

	runSteps(t, daemon, 2)

	if len(recorded.requests) != 1 || !slices.Contains(calls.calls, "forget") {
		t.Fatalf("installed %d times and did %v, want the serving box to forget any live copy", len(recorded.requests), calls.calls)
	}
}

func TestABoxNoCompanyHoldsForgetsItsLiveCopy(t *testing.T) {
	plane := &fakePlane{}
	daemon, _ := daemonFor(t, plane, &installs{})
	calls := &liveDatabaseCalls{}
	calls.wire(&daemon)

	runSteps(t, daemon, 1)

	if !slices.Equal(calls.calls, []string{"forget"}) {
		t.Fatalf("a box no company holds did %v, want it to forget its live copy", calls.calls)
	}
}
