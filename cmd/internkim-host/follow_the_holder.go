package main

import (
	"context"
	"errors"
	"log"
	"os"
	"sync"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/box"
	"github.com/yeomyeonggeori/internkim/internal/companyhost"
	"github.com/yeomyeonggeori/internkim/internal/filestream"
	"github.com/yeomyeonggeori/internkim/internal/offsite"
	"github.com/yeomyeonggeori/internkim/internal/walstream"
)

const followedEvery = 10 * time.Second

var (
	followedFolders = []string{walstream.PiecesFolder, filestream.EntriesFolder}
	quietRounds     = []error{errBuiltAgainLater, errFollowedAgainLater, errStoppedAtAGap, walstream.ErrNoBaseBackup, filestream.ErrNoFullEntry}
)

type holderFollowing struct {
	mutex     sync.Mutex
	following box.Following
	stop      context.CancelFunc
	stopped   chan struct{}
}

var thisBoxHolderFollowing holderFollowing

func followTheHolder(ctx context.Context, following box.Following) {
	thisBoxHolderFollowing.start(ctx, following)
}

func stopFollowingTheHolder() {
	thisBoxHolderFollowing.end()
}

func forgetWhatThisBoxFollowed() error {
	stopFollowingTheHolder()
	return errors.Join(forgetTheLiveDatabase(), thisBoxFollowedFileJournal().Forget())
}

func letGoOfTheCompanyThisBoxFollowed() error {
	if !thisBoxFollowedFileJournal().IsKept() {
		return forgetWhatThisBoxFollowed()
	}
	stopFollowingTheHolder()
	log.Printf("no company holds this box any longer, so it removes the company it followed: the files, the people's accounts and the live copy of the database")
	if errorValue := companyhost.ForgetEveryCompany(thisComputer{}, os.Stdout); errorValue != nil {
		return errorValue
	}
	return forgetWhatThisBoxFollowed()
}

func (holder *holderFollowing) start(ctx context.Context, following box.Following) {
	holder.mutex.Lock()
	defer holder.mutex.Unlock()
	holder.following = following
	if holder.stop != nil {
		return
	}
	running, stop := context.WithCancel(ctx)
	stopped := make(chan struct{})
	holder.stop, holder.stopped = stop, stopped
	go func() {
		defer close(stopped)
		followUntilStopped(running, holder.latest)
	}()
}

func (holder *holderFollowing) end() {
	holder.mutex.Lock()
	stop, stopped := holder.stop, holder.stopped
	holder.stop, holder.stopped = nil, nil
	holder.mutex.Unlock()
	if stop == nil {
		return
	}
	stop()
	<-stopped
}

func (holder *holderFollowing) latest() box.Following {
	holder.mutex.Lock()
	defer holder.mutex.Unlock()
	return holder.following
}

type followingRounds struct {
	keepTheDatabaseLive  func(context.Context, keptOffTheBox) error
	followTheFileJournal func(context.Context, keptOffTheBox) error
	listedBefore         *offsite.Listings
}

func followUntilStopped(ctx context.Context, latest func() box.Following) {
	database := &liveDatabaseFollowing{waitAfterABuild: firstWaitAfterAFailedBuild}
	rounds := followingRounds{keepTheDatabaseLive: database.keepLive, followTheFileJournal: followTheFileJournalOfThisBox()}
	startEvery(ctx, followedEvery, func() { rounds.followOnce(ctx, latest()) })
}

func startEvery(ctx context.Context, period time.Duration, round func()) {
	ticker := time.NewTicker(period)
	defer ticker.Stop()
	for {
		round()
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

func (rounds *followingRounds) followOnce(ctx context.Context, following box.Following) {
	started := time.Now()
	listings := &offsite.Listings{}
	kept := keptOffTheBox{destination: companyDestinationOf(following.Session), keyring: following.Keyring, holdsTheCompanyKey: true}
	kept.destination.Store.Listings = listings
	databaseError := rounds.keepTheDatabaseLive(ctx, kept)
	filesError := rounds.followTheFileJournal(ctx, kept)
	logWhatTheRoundCouldNotDo(ctx, "keeping a live copy of the company database", databaseError)
	logWhatTheRoundCouldNotDo(ctx, "following the company's file journal", filesError)
	logALongRound(time.Since(started))
	if databaseError == nil && filesError == nil {
		rounds.reportWhatTheRoundBeforeListed(ctx, following)
	}
	rounds.listedBefore = listings
}

func (rounds *followingRounds) reportWhatTheRoundBeforeListed(ctx context.Context, following box.Following) {
	if rounds.listedBefore == nil {
		return
	}
	listedThrough, isEveryFolderListed := rounds.listedBefore.NewestIn(followedFolders)
	if !isEveryFolderListed {
		return
	}
	logWhatTheRoundCouldNotDo(ctx, "reporting how far this box followed the company's log", following.ReportFollowed(ctx, listedThrough))
}

func logWhatTheRoundCouldNotDo(ctx context.Context, doing string, errorValue error) {
	if !isWorthSaying(ctx, errorValue) {
		return
	}
	log.Printf("%s: %v; trying again in %s", doing, errorValue, followedEvery)
}

func isWorthSaying(ctx context.Context, errorValue error) bool {
	if errorValue == nil || ctx.Err() != nil {
		return false
	}
	for _, quiet := range quietRounds {
		if errors.Is(errorValue, quiet) {
			return false
		}
	}
	return true
}

func logALongRound(took time.Duration) {
	if took <= followedEvery {
		return
	}
	log.Printf("a round of following the company's log took %s, longer than the %s between rounds; the record counts a follower behind once what it reports is 30 seconds old", took.Round(time.Millisecond), followedEvery)
}
