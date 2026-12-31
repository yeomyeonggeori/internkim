package box

import (
	"context"
	"errors"
	"slices"
	"testing"
	"time"
)

type followingCalls struct {
	calls []string
}

func (recorded *followingCalls) wire(daemon *Daemon) {
	daemon.FollowTheHolder = func(context.Context, Following) { recorded.calls = append(recorded.calls, "follow") }
	daemon.StopFollowingTheHolder = func() { recorded.calls = append(recorded.calls, "stop") }
	daemon.LetGoOfWhatItFollowed = func() error {
		recorded.calls = append(recorded.calls, "let go")
		return nil
	}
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

func TestABoxNoCompanyHoldsLetsGoOfTheCompanyItFollowed(t *testing.T) {
	plane := &fakePlane{}
	daemon, _ := daemonFor(t, plane, &installs{})
	calls := &followingCalls{}
	calls.wire(&daemon)

	runSteps(t, daemon, 1)

	if !slices.Equal(calls.calls, []string{"let go"}) {
		t.Fatalf("a box no company holds did %v, want it to let go of the company it followed", calls.calls)
	}
}

func TestABoxThatLostTheCompanyStopsServingBeforeItAsksForItBackOrTakesARelease(t *testing.T) {
	plane := &fakePlane{isClaimed: true, accessToken: "follower.session.token", isFollower: true, leaseOutcome: LeaseTaken, targetVersion: "v0.0.2"}
	daemon, places := daemonFor(t, plane, &installs{})
	plane.sealedModelKey = sealTo(t, identityOf(t, places), "sk-or-v1-sample")
	if errorValue := MarkInstalledCompany(places.StateDirectoryPath, sampleCompanyID); errorValue != nil {
		t.Fatal(errorValue)
	}
	daemon.PackageVersion = "v0.0.1"
	daemon.HolderWatch = &HolderWatch{}
	daemon.Woken = make(chan struct{}, 1)
	defer daemon.HolderWatch.end()
	isRefusing := true
	taken := []string{}
	daemon.FollowRelease = func(targetVersion string) error {
		if installed := installedCompanyIn(places.StateDirectoryPath); installed != "" {
			t.Errorf("the box took %s while still marked as running %s", targetVersion, installed)
		}
		taken = append(taken, targetVersion)
		return nil
	}
	daemon.StandDown = func() error {
		if isRefusing {
			return errors.New("a service would not stop")
		}
		return nil
	}

	runSteps(t, daemon, 1)
	select {
	case <-daemon.Woken:
		t.Fatal("a box that could not stop its services took the company again, and would have gone on serving what it held before")
	case <-time.After(300 * time.Millisecond):
	}
	if len(taken) != 0 {
		t.Fatalf("a box that could not stop its services took %v", taken)
	}

	isRefusing = false
	runSteps(t, daemon, 1)
	select {
	case <-daemon.Woken:
	case <-time.After(5 * time.Second):
		t.Fatal("a box that stopped its services never asked for the company")
	}
	if len(taken) != 1 {
		t.Fatalf("a box that stopped its services took %v", taken)
	}
}

func TestABoxThatLostTheCompanyStandsDownBeforeItFollowsTheHolder(t *testing.T) {
	plane := &fakePlane{isClaimed: true, accessToken: "follower.session.token", isFollower: true}
	daemon, places := daemonFor(t, plane, &installs{})
	plane.sealedModelKey = sealTo(t, identityOf(t, places), "sk-or-v1-sample")
	if errorValue := MarkInstalledCompany(places.StateDirectoryPath, sampleCompanyID); errorValue != nil {
		t.Fatal(errorValue)
	}
	recorded := &followingCalls{}
	recorded.wire(&daemon)
	daemon.StandDown = func() error {
		recorded.calls = append(recorded.calls, "stand down")
		return nil
	}

	runSteps(t, daemon, 1)

	if !slices.Equal(recorded.calls, []string{"stand down", "follow"}) {
		t.Fatalf("a box that held the company did %v, want it to stop its services before a full file journal entry empties their roots", recorded.calls)
	}
}
