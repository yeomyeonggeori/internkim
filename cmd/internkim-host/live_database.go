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
	"sync"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/box"
	"github.com/yeomyeonggeori/internkim/internal/companyhost"
	"github.com/yeomyeonggeori/internkim/internal/offsite"
	"github.com/yeomyeonggeori/internkim/internal/runtime/blueclaw"
	"github.com/yeomyeonggeori/internkim/internal/walstream"
)

const (
	liveDatabaseKeptEvery      = 10 * time.Second
	firstWaitAfterAFailedBuild = time.Minute
	longestWaitAfterFailures   = 30 * time.Minute
)

func thisBoxLiveDatabase() walstream.LiveDatabase {
	major, _ := strconv.Atoi(blueclaw.CarriedDatabaseMajor)
	return walstream.LiveDatabase{DataPath: blueclaw.CompanyHostLiveDatabasePath, CarriedMajor: major}
}

type liveDatabaseKeeper struct {
	mutex   sync.Mutex
	session box.Session
	keyring box.Keyring
	stop    context.CancelFunc
	stopped chan struct{}
}

var liveKeeper liveDatabaseKeeper

func keepTheDatabaseLive(ctx context.Context, session box.Session, keyring box.Keyring) {
	liveKeeper.mutex.Lock()
	defer liveKeeper.mutex.Unlock()
	liveKeeper.session, liveKeeper.keyring = session, keyring
	if liveKeeper.stop != nil {
		return
	}
	keeping, stop := context.WithCancel(ctx)
	stopped := make(chan struct{})
	liveKeeper.stop, liveKeeper.stopped = stop, stopped
	go func() {
		defer close(stopped)
		liveKeeper.keep(keeping)
	}()
}

func stopKeepingTheDatabaseLive() {
	liveKeeper.mutex.Lock()
	stop, stopped := liveKeeper.stop, liveKeeper.stopped
	liveKeeper.stop, liveKeeper.stopped = nil, nil
	liveKeeper.mutex.Unlock()
	if stop == nil {
		return
	}
	stop()
	<-stopped
}

func forgetTheLiveDatabase() error {
	stopKeepingTheDatabaseLive()
	if _, errorValue := os.Stat(blueclaw.CompanyHostLiveDatabasePath); errors.Is(errorValue, fs.ErrNotExist) {
		return nil
	}
	if errorValue := stopTheLiveDatabase(); errorValue != nil {
		return errorValue
	}
	log.Printf("this box no longer stands by, so it removes its live copy of the company database")
	return thisBoxLiveDatabase().Forget()
}

func (keeper *liveDatabaseKeeper) latest() (box.Session, box.Keyring) {
	keeper.mutex.Lock()
	defer keeper.mutex.Unlock()
	return keeper.session, keeper.keyring
}

func (keeper *liveDatabaseKeeper) keep(ctx context.Context) {
	waitAfterABuild := firstWaitAfterAFailedBuild
	for {
		session, keyring := keeper.latest()
		wait := liveDatabaseKeptEvery
		isABuild, errorValue := keepTheDatabaseLiveOnce(ctx, thisBoxLiveDatabase(), thisBoxLiveDatabaseService(), companyDestinationOf(session), keyring)
		switch {
		case errorValue != nil && isABuild:
			wait, waitAfterABuild = waitAfterABuild, min(waitAfterABuild*2, longestWaitAfterFailures)
		case errorValue == nil && isABuild:
			waitAfterABuild = firstWaitAfterAFailedBuild
		}
		if errorValue != nil && ctx.Err() == nil {
			log.Printf("keeping a live copy of the company database: %v; trying again in %s", errorValue, wait)
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(wait):
		}
	}
}

type liveDatabaseService struct {
	start   func() error
	stop    func() error
	promote func() error
}

func thisBoxLiveDatabaseService() liveDatabaseService {
	return liveDatabaseService{
		start: startTheLiveDatabase,
		stop:  stopTheLiveDatabase,
		promote: func() error {
			return companyhost.PromoteTheLiveCopy(thisComputer{}, os.Stdout)
		},
	}
}

func keepTheDatabaseLiveOnce(ctx context.Context, live walstream.LiveDatabase, service liveDatabaseService, destination offsite.Destination, keyring box.Keyring) (bool, error) {
	_, isABuild, errorValue := catchTheLiveDatabaseUp(ctx, live, service, destination, keyring)
	if errors.Is(errorValue, walstream.ErrNoBaseBackup) {
		return isABuild, nil
	}
	return isABuild, errorValue
}

func catchTheLiveDatabaseUp(ctx context.Context, live walstream.LiveDatabase, service liveDatabaseService, destination offsite.Destination, keyring box.Keyring) (walstream.LiveProgress, bool, error) {
	progress, errorValue := live.KeepUp(ctx, destination, keyring)
	if errors.Is(errorValue, walstream.ErrLiveDatabaseBehind) {
		log.Printf("%v; building it again from the newest base backup", errorValue)
	}
	if errors.Is(errorValue, walstream.ErrNoLiveDatabase) || errors.Is(errorValue, walstream.ErrLiveDatabaseBehind) {
		progress, errorValue = buildTheLiveDatabase(ctx, live, service, destination, keyring)
		return progress, true, errorValue
	}
	if errorValue != nil {
		return walstream.LiveProgress{}, false, errorValue
	}
	return progress, false, service.start()
}

func buildTheLiveDatabase(ctx context.Context, live walstream.LiveDatabase, service liveDatabaseService, destination offsite.Destination, keyring box.Keyring) (walstream.LiveProgress, error) {
	if errorValue := service.stop(); errorValue != nil {
		return walstream.LiveProgress{}, errorValue
	}
	cache := offsite.ChunkCache{DirectoryPath: filepath.Join(blueclaw.CompanyHostBackupsPath, "live-base-chunks")}
	defer os.RemoveAll(cache.DirectoryPath)
	progress, errorValue := live.Build(ctx, destination, keyring, cache)
	if errorValue != nil {
		return walstream.LiveProgress{}, errorValue
	}
	if errorValue := giveToTheDatabaseAccount(live.DataPath); errorValue != nil {
		return walstream.LiveProgress{}, errors.Join(errorValue, live.Forget())
	}
	log.Printf("built a live copy of the company database from %s and %d pieces of kept WAL, to %s", progress.BaseBackup, progress.Pieces, progress.Through)
	return progress, service.start()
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
