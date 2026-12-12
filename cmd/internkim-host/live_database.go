package main

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"log"
	"os"
	"os/user"
	"path/filepath"
	"strconv"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/box"
	"github.com/yeomyeonggeori/internkim/internal/companyhost"
	"github.com/yeomyeonggeori/internkim/internal/offsite"
	"github.com/yeomyeonggeori/internkim/internal/runtime/blueclaw"
	"github.com/yeomyeonggeori/internkim/internal/walstream"
)

const (
	firstWaitAfterAFailedBuild  = time.Minute
	longestWaitAfterFailures    = 30 * time.Minute
	firstStandingAllowance      = 30 * time.Second
	longestStandingAllowance    = 30 * time.Minute
	answerBudgetAtATakeOver     = 15 * time.Second
	startingUpBudgetAtATakeOver = 30 * time.Second
	standingBudgetAtATakeOver   = 10 * time.Second
	replayCheckedEvery          = 200 * time.Millisecond
)

func thisBoxLiveDatabase() walstream.LiveDatabase {
	major, _ := strconv.Atoi(blueclaw.CarriedDatabaseMajor)
	return walstream.LiveDatabase{DataPath: blueclaw.CompanyHostLiveDatabasePath, CarriedMajor: major}
}

func forgetTheLiveDatabase() error {
	if _, errorValue := os.Stat(blueclaw.CompanyHostLiveDatabasePath); errors.Is(errorValue, fs.ErrNotExist) {
		return nil
	}
	if errorValue := stopTheLiveDatabase(); errorValue != nil {
		return errorValue
	}
	log.Printf("this box no longer follows the company, so it removes its live copy of the company database")
	return thisBoxLiveDatabase().Forget()
}

var (
	errBuiltAgainLater           = errors.New("the live copy of the company database is built again once its wait after a failed build ends")
	errTheLiveCopyHasNotReplayed = errors.New("the live copy of the company database has not replayed the WAL the round before wrote into it")
	errTheLiveCopyStandsStill    = errors.New("the live copy of the company database stands still short of the WAL it was given")
)

type liveDatabaseFollowing struct {
	live                walstream.LiveDatabase
	service             liveDatabaseService
	waitAfterABuild     time.Duration
	buildAgainAt        time.Time
	wroteBefore         walstream.Position
	wroteTheRoundBefore bool
	watched             replayWatch
	standingAllowance   time.Duration
}

func thisBoxLiveDatabaseFollowing() *liveDatabaseFollowing {
	return &liveDatabaseFollowing{
		live:              thisBoxLiveDatabase(),
		service:           thisBoxLiveDatabaseService(),
		waitAfterABuild:   firstWaitAfterAFailedBuild,
		standingAllowance: firstStandingAllowance,
	}
}

func (following *liveDatabaseFollowing) keepLive(ctx context.Context, kept keptOffTheBox) error {
	if time.Now().Before(following.buildAgainAt) {
		return errBuiltAgainLater
	}
	progress, isABuild, errorValue := catchTheLiveDatabaseUp(ctx, following.live, following.service, kept.destination, kept.keyring)
	switch {
	case isABuild && isWorthSaying(context.Background(), errorValue):
		following.buildAgainAt = time.Now().Add(following.waitAfterABuild)
		following.waitAfterABuild = min(following.waitAfterABuild*2, longestWaitAfterFailures)
	case isABuild:
		following.waitAfterABuild = firstWaitAfterAFailedBuild
	}
	if errorValue != nil {
		following.wroteTheRoundBefore = false
		return errorValue
	}
	wroteBefore, wroteTheRoundBefore := following.wroteBefore, following.wroteTheRoundBefore
	following.wroteBefore, following.wroteTheRoundBefore = progress.Through, true
	if !wroteTheRoundBefore {
		return fmt.Errorf("%w: the round before wrote it nothing", errTheLiveCopyHasNotReplayed)
	}
	return following.requireTheReplayOf(ctx, kept, wroteBefore)
}

func (following *liveDatabaseFollowing) requireTheReplayOf(ctx context.Context, kept keptOffTheBox, wroteBefore walstream.Position) error {
	replay, errorValue := following.service.replay(ctx)
	if errorValue != nil {
		return errorValue
	}
	now := time.Now()
	following.watched = following.watched.after(replay, now)
	isReplayed, errorValue := following.live.HasReplayed(replay, wroteBefore)
	if errorValue != nil {
		return errorValue
	}
	if isReplayed {
		following.standingAllowance = firstStandingAllowance
		following.watched = replayWatch{last: replay, movedAt: now}
		return nil
	}
	standing := following.watched.standsStillFor(now)
	if standing < following.standingAllowance {
		return fmt.Errorf("%w: it %s, and the round before wrote it WAL to %s", errTheLiveCopyHasNotReplayed, replay, wroteBefore)
	}
	log.Printf("the live copy of the company database %s and has not moved for %s, while the round before wrote it WAL to %s; building it again", replay, standing.Round(time.Second), wroteBefore)
	following.standingAllowance = min(following.standingAllowance*2, longestStandingAllowance)
	following.watched = replayWatch{movedAt: now}
	if _, errorValue := buildTheLiveDatabase(ctx, following.service, kept.destination, kept.keyring); errorValue != nil {
		return errorValue
	}
	return errTheLiveCopyHasNotReplayed
}

type replayWatch struct {
	last    walstream.Replay
	movedAt time.Time
}

func (watch replayWatch) after(replay walstream.Replay, now time.Time) replayWatch {
	if watch.movedAt.IsZero() || replay != watch.last {
		return replayWatch{last: replay, movedAt: now}
	}
	return watch
}

func (watch replayWatch) standsStillFor(now time.Time) time.Duration {
	return now.Sub(watch.movedAt)
}

type liveDatabaseService struct {
	start   func() error
	stop    func() error
	promote func() error
	replay  func(ctx context.Context) (walstream.Replay, error)
	build   func(ctx context.Context, destination offsite.Destination, keyring box.Keyring) (walstream.LiveProgress, error)
}

func thisBoxLiveDatabaseService() liveDatabaseService {
	return liveDatabaseService{
		start: startTheLiveDatabase,
		stop:  stopTheLiveDatabase,
		promote: func() error {
			return companyhost.PromoteTheLiveCopy(thisComputer{}, os.Stdout)
		},
		replay: replayOfThisBoxLiveDatabase,
		build:  buildThisBoxLiveDatabase,
	}
}

func replayOfThisBoxLiveDatabase(ctx context.Context) (walstream.Replay, error) {
	layout, errorValue := companyhost.LayoutOfThisMachine()
	if errorValue != nil {
		return walstream.Replay{}, errorValue
	}
	layout.DatabaseSocketDirectory = blueclaw.CompanyHostLiveDatabasePath
	return thisBoxLiveDatabase().ReplayOf(ctx, walstream.DatabaseConnection(layout)), nil
}

func catchTheLiveDatabaseUp(ctx context.Context, live walstream.LiveDatabase, service liveDatabaseService, destination offsite.Destination, keyring box.Keyring) (walstream.LiveProgress, bool, error) {
	progress, errorValue := live.KeepUp(ctx, destination, keyring)
	if errors.Is(errorValue, walstream.ErrLiveDatabaseBehind) {
		log.Printf("%v; building it again from the newest base backup", errorValue)
	}
	if errors.Is(errorValue, walstream.ErrNoLiveDatabase) || errors.Is(errorValue, walstream.ErrLiveDatabaseBehind) {
		progress, errorValue = buildTheLiveDatabase(ctx, service, destination, keyring)
		return progress, true, errorValue
	}
	if errorValue != nil {
		return walstream.LiveProgress{}, false, errorValue
	}
	return progress, false, service.start()
}

func buildTheLiveDatabase(ctx context.Context, service liveDatabaseService, destination offsite.Destination, keyring box.Keyring) (walstream.LiveProgress, error) {
	if errorValue := service.stop(); errorValue != nil {
		return walstream.LiveProgress{}, errorValue
	}
	progress, errorValue := service.build(ctx, destination, keyring)
	if errorValue != nil {
		return walstream.LiveProgress{}, errorValue
	}
	log.Printf("built a live copy of the company database from %s and %d pieces of kept WAL, to %s", progress.BaseBackup, progress.Pieces, progress.Through)
	return progress, service.start()
}

func buildThisBoxLiveDatabase(ctx context.Context, destination offsite.Destination, keyring box.Keyring) (walstream.LiveProgress, error) {
	live := thisBoxLiveDatabase()
	cache := offsite.ChunkCache{DirectoryPath: filepath.Join(blueclaw.CompanyHostBackupsPath, "live-base-chunks")}
	defer os.RemoveAll(cache.DirectoryPath)
	progress, errorValue := live.Build(ctx, destination, keyring, cache)
	if errorValue != nil {
		return walstream.LiveProgress{}, errorValue
	}
	if errorValue := giveToTheDatabaseAccount(live.DataPath); errorValue != nil {
		return walstream.LiveProgress{}, errors.Join(errorValue, live.Forget())
	}
	return progress, nil
}

func promoteTheLiveCopyInto(kept keptOffTheBox) func(dataDirectoryPath string) error {
	return func(dataDirectoryPath string) error {
		return promoteTheLiveCopy(context.Background(), thisBoxLiveDatabase(), thisBoxLiveDatabaseService(), kept, dataDirectoryPath)
	}
}

func promoteTheLiveCopy(ctx context.Context, live walstream.LiveDatabase, service liveDatabaseService, kept keptOffTheBox, dataDirectoryPath string) error {
	errorValue := promoteTheLiveCopyWhereItStands(ctx, live, service, kept, dataDirectoryPath)
	if errorValue == nil || errors.Is(errorValue, companyhost.ErrNoKeptWAL) {
		return errorValue
	}
	fmt.Printf("  the live copy of the database could not be promoted, so it is built again: %v\n", errorValue)
	if errorValue := errors.Join(service.stop(), live.Forget()); errorValue != nil {
		return errorValue
	}
	return promoteTheLiveCopyWhereItStands(ctx, live, service, kept, dataDirectoryPath)
}

func promoteTheLiveCopyWhereItStands(ctx context.Context, live walstream.LiveDatabase, service liveDatabaseService, kept keptOffTheBox, dataDirectoryPath string) error {
	started := time.Now()
	if errorValue := service.stop(); errorValue != nil {
		return errorValue
	}
	progress, _, errorValue := catchTheLiveDatabaseUp(ctx, live, service, kept.destination, kept.keyring)
	if errors.Is(errorValue, walstream.ErrNoBaseBackup) {
		return companyhost.ErrNoKeptWAL
	}
	if errorValue != nil {
		return errorValue
	}
	if errorValue := waitUntilItReplayed(ctx, live, service, progress.Through); errorValue != nil {
		return errorValue
	}
	if errorValue := service.promote(); errorValue != nil {
		return errorValue
	}
	if errorValue := service.stop(); errorValue != nil {
		return errorValue
	}
	if errorValue := live.MoveTo(dataDirectoryPath); errorValue != nil {
		return errorValue
	}
	fmt.Printf("  the live copy of the database, kept from %s, caught up to %s and was promoted in %s\n", progress.BaseBackup, progress.Through, time.Since(started).Round(time.Millisecond))
	return nil
}

func waitUntilItReplayed(ctx context.Context, live walstream.LiveDatabase, service liveDatabaseService, through walstream.Position) error {
	watched := replayWatch{movedAt: time.Now()}
	for {
		replay, errorValue := service.replay(ctx)
		if errorValue != nil {
			return errorValue
		}
		isReplayed, errorValue := live.HasReplayed(replay, through)
		if errorValue != nil || isReplayed {
			return errorValue
		}
		now := time.Now()
		watched = watched.after(replay, now)
		if standing := watched.standsStillFor(now); standing >= budgetAtATakeOver(replay) {
			return fmt.Errorf("%w: it %s for %s, and the company kept WAL to %s", errTheLiveCopyStandsStill, replay, standing.Round(time.Millisecond), through)
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(replayCheckedEvery):
		}
	}
}

func budgetAtATakeOver(replay walstream.Replay) time.Duration {
	switch {
	case replay.Answers:
		return standingBudgetAtATakeOver
	case replay.StartingUp:
		return startingUpBudgetAtATakeOver
	}
	return answerBudgetAtATakeOver
}

func startTheLiveDatabase() error {
	state, errorValue := companyhost.StateOfTheService(thisComputer{}, blueclaw.CompanyHostLiveDatabaseServiceName)
	if errorValue != nil {
		return errorValue
	}
	if state == companyhost.ServiceRunning {
		return nil
	}
	return companyhost.StartTheService(thisComputer{}, blueclaw.CompanyHostLiveDatabaseServiceName, os.Stdout)
}

func stopTheLiveDatabase() error {
	state, errorValue := companyhost.StateOfTheService(thisComputer{}, blueclaw.CompanyHostLiveDatabaseServiceName)
	if errorValue != nil {
		return errorValue
	}
	if state != companyhost.ServiceRunning {
		return nil
	}
	return companyhost.StopTheService(thisComputer{}, blueclaw.CompanyHostLiveDatabaseServiceName, os.Stdout)
}

func giveToTheDatabaseAccount(directoryPath string) error {
	account, errorValue := user.Lookup(blueclaw.CompanyHostDatabaseUser)
	if errorValue != nil {
		return fmt.Errorf("finding %s, who runs the live copy of the company database: %w", blueclaw.CompanyHostDatabaseUser, errorValue)
	}
	userID, errorValue := strconv.Atoi(account.Uid)
	if errorValue != nil {
		return errorValue
	}
	groupID, errorValue := strconv.Atoi(account.Gid)
	if errorValue != nil {
		return errorValue
	}
	return filepath.WalkDir(directoryPath, func(entryPath string, _ fs.DirEntry, walkError error) error {
		if walkError != nil {
			return walkError
		}
		return os.Lchown(entryPath, userID, groupID)
	})
}
