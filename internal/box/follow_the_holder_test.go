package box

import (
	"context"
	"slices"
	"testing"
)

type followingCalls struct {
	calls []string
}

func (recorded *followingCalls) wire(daemon *Daemon) {
	daemon.FollowTheHolder = func(context.Context, Session, Keyring) { recorded.calls = append(recorded.calls, "follow") }
	daemon.StopFollowingTheHolder = func() { recorded.calls = append(recorded.calls, "stop") }
	daemon.ForgetWhatItFollowed = func() error {
		recorded.calls = append(recorded.calls, "forget")
		return nil
	}
	daemon.TakeOver = func(context.Context, Session, Keyring) error {
		recorded.calls = append(recorded.calls, "take over")
		return ErrTakeOverUnderway
	}
}

func TestAFollowerFollowsTheHolderAndStopsBeforeItTakesTheCompanyOver(t *testing.T) {
	plane := &fakePlane{isClaimed: true, accessToken: "standby.session.token", isFollower: true}
	daemon, places := daemonFor(t, plane, &installs{})
	plane.sealedModelKey = sealTo(t, identityOf(t, places), "sk-or-v1-sample")
	recorded := &followingCalls{}
	recorded.wire(&daemon)

	runSteps(t, daemon, 2)
	plane.isFollower = false
	runSteps(t, daemon, 1)

	wanted := []string{"follow", "follow", "stop", "take over"}
	if !slices.Equal(recorded.calls, wanted) {
		t.Fatalf("the box did %v, want %v: the take-over promotes the live copy and catches the followed files up, so following stops and what was followed is kept, never forgotten", recorded.calls, wanted)
	}
}

func TestABoxThatHoldsTheCompanyForgetsWhatItFollowed(t *testing.T) {
	plane := &fakePlane{isClaimed: true, accessToken: "service.session.token"}
	recorded := &installs{}
	daemon, places := daemonFor(t, plane, recorded)
	plane.sealedModelKey = sealTo(t, identityOf(t, places), "sk-or-v1-sample")
	calls := &followingCalls{}
	calls.wire(&daemon)
	daemon.TakeOver = nil

	runSteps(t, daemon, 2)

	if len(recorded.requests) != 1 || !slices.Contains(calls.calls, "forget") {
		t.Fatalf("installed %d times and did %v, want the box that holds the company to forget what it followed", len(recorded.requests), calls.calls)
	}
}

func TestABoxNoCompanyHoldsForgetsWhatItFollowed(t *testing.T) {
	plane := &fakePlane{}
	daemon, _ := daemonFor(t, plane, &installs{})
	calls := &followingCalls{}
	calls.wire(&daemon)

	runSteps(t, daemon, 1)

	if !slices.Equal(calls.calls, []string{"forget"}) {
		t.Fatalf("a box no company holds did %v, want it to forget what it followed", calls.calls)
	}
}
