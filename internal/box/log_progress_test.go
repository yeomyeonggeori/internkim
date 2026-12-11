package box

import (
	"errors"
	"testing"
	"time"
)

func TestTheLogKeepsUpOnlyWhileItIsFollowed(t *testing.T) {
	progress := &LogProgress{}
	if errorValue := progress.KeepsUp(); !errors.Is(errorValue, ErrLogNotFollowed) {
		t.Fatalf("a log nothing follows keeps up by %v", errorValue)
	}
	progress.Follows(0x1000)
	if errorValue := progress.KeepsUp(); errorValue != nil {
		t.Fatalf("an idle followed log does not keep up: %v, so an idle holder could never write its heartbeat", errorValue)
	}
	progress.StopsFollowing(errors.New("the database ended the stream"))
	if errorValue := progress.KeepsUp(); !errors.Is(errorValue, ErrLogNotFollowed) {
		t.Fatalf("a log whose follower stopped keeps up by %v", errorValue)
	}
}

func TestAPieceInFlightCountsUntilItIsSlowerThanTheLeaseAllows(t *testing.T) {
	clock := time.Date(2026, 12, 11, 9, 0, 0, 0, time.UTC)
	progress := &LogProgress{Now: func() time.Time { return clock }}
	progress.Follows(0x1000)
	progress.StartsKeeping()

	clock = clock.Add(SlowestKeepThatCounts)
	if errorValue := progress.KeepsUp(); errorValue != nil {
		t.Fatalf("a piece in flight for %s stopped the log keeping up: %v, so one slow upload stops a healthy holder", SlowestKeepThatCounts, errorValue)
	}
	clock = clock.Add(time.Millisecond)
	if progress.KeepsUp() == nil {
		t.Fatal("a piece stuck past the slowest keep that counts still keeps the log up")
	}
	progress.HasKept()
	if errorValue := progress.KeepsUp(); errorValue != nil {
		t.Fatalf("the log does not keep up once the slow piece was kept: %v", errorValue)
	}
}

func TestARefusedPieceKeepsTheLogBehindUntilOneIsKeptEvenAcrossAFollowerRestart(t *testing.T) {
	progress := &LogProgress{}
	progress.Follows(0x1000)
	progress.StartsKeeping()
	progress.FailedToKeep(0x1800, errors.New("the store refused the WAL piece"))
	progress.StopsFollowing(errors.New("keeping the WAL piece failed"))
	progress.Follows(0x1000)

	if progress.KeepsUp() == nil {
		t.Fatal("a follower that came back after a refused piece keeps up before it kept anything, so a store refusing the log never lets the holder lapse")
	}
	progress.StartsKeeping()
	progress.HasKept()
	if errorValue := progress.KeepsUp(); errorValue != nil {
		t.Fatalf("the log does not keep up after a piece was kept: %v", errorValue)
	}
}

func TestAFollowerThatComesBackPastTheRefusedPieceIsNoLongerBehind(t *testing.T) {
	progress := &LogProgress{}
	progress.Follows(0x1000)
	progress.StartsKeeping()
	progress.FailedToKeep(0x1800, errors.New("the store's answer to the WAL piece was lost"))
	progress.StopsFollowing(errors.New("keeping the WAL piece failed"))

	progress.Follows(0x1800)

	if errorValue := progress.KeepsUp(); errorValue != nil {
		t.Fatalf("a follower that found the store already holding the piece it thought refused is still behind: %v, so an idle holder could never write its heartbeat again", errorValue)
	}
}
