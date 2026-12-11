package main

import (
	"context"
	"errors"
	"fmt"
	"log"
	"os"
	"os/signal"
	"path/filepath"
	"sync"
	"sync/atomic"
	"syscall"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/box"
	"github.com/yeomyeonggeori/internkim/internal/companyhost"
	"github.com/yeomyeonggeori/internkim/internal/offsite"
	"github.com/yeomyeonggeori/internkim/internal/runtime/blueclaw"
	"github.com/yeomyeonggeori/internkim/internal/walstream"
)

const (
	releaseVerb                    = "release"
	walProgressSocketMode          = 0o600
	walProgressSocketDirectoryMode = 0o700
	followAgainAfter               = 2 * time.Second
	longestWaitToFollowAgain       = 30 * time.Second
)

func runWalFollow(arguments []string) error {
	if errorValue := companyhost.RequireAdministrator(); errorValue != nil {
		return errorValue
	}
	layout, errorValue := companyhost.LayoutOfThisMachine()
	if errorValue != nil {
		return errorValue
	}
	if len(arguments) == 1 && arguments[0] == releaseVerb {
		return walstream.ReleaseTheStandby(context.Background(), walstream.DatabaseConnection(layout))
	}
	if len(arguments) != 0 {
		return fmt.Errorf("wal-follow takes no arguments, or %q to let the database commit without waiting for the hosted store", releaseVerb)
	}
	if errorValue := makeTheSocketDirectory(layout.WALProgressSocketPath(), walProgressSocketDirectoryMode); errorValue != nil {
		return errorValue
	}
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGTERM, os.Interrupt)
	defer stop()
	return keepWhatThisBoxKeeps(ctx, func(outer, watched context.Context, kept keptOffTheBox) error {
		return keepTheWAL(outer, watched, kept, layout)
	})
}

func keepTheWAL(ctx, watched context.Context, kept keptOffTheBox, layout blueclaw.CompanyHostLayout) error {
	if !kept.holdsTheCompanyKey {
		return keepNoWAL(watched, layout)
	}
	errorValue := followTheWAL(watched, kept, layout)
	if ctx.Err() == nil && watched.Err() != nil {
		return walstream.ReleaseTheStandby(ctx, walstream.DatabaseConnection(layout))
	}
	return errorValue
}

func followTheWAL(ctx context.Context, kept keptOffTheBox, layout blueclaw.CompanyHostLayout) error {
	following, stop := context.WithCancel(ctx)
	defer stop()
	progress := &box.LogProgress{}
	pieces := walstream.NewPiecesSinceBaseBackup()
	keepBaseBackups := sync.OnceFunc(func() {
		go walstream.KeepBaseBackups(following, walstream.ReplicationConnection(layout), kept.destination, kept.keyring, companyhost.PackageVersion, pieces)
	})
	serving := make(chan error, 1)
	go func() {
		serving <- walstream.ServeTheLogProgress(following, layout.WALProgressSocketPath(), walProgressSocketMode, progress)
	}()
	followedAgain := make(chan error, 1)
	go func() {
		followedAgain <- followAgainUntilStopped(following, func(attempt context.Context, reachedTheStream func()) error {
			return walFollower(kept, layout, progress, pieces, func() { keepBaseBackups(); reachedTheStream() }).Run(attempt)
		})
	}()
	select {
	case errorValue := <-serving:
		stop()
		<-followedAgain
		return errorValue
	case errorValue := <-followedAgain:
		stop()
		<-serving
		return errorValue
	}
}

type followAttempt func(attempt context.Context, reachedTheStream func()) error

func followAgainUntilStopped(ctx context.Context, follow followAttempt) error {
	again := followingAgain{}
	for {
		hasStreamed, errorValue := followOnce(ctx, follow)
		if ctx.Err() != nil {
			return errorValue
		}
		wait := again.after(errorValue, hasStreamed)
		log.Printf("following the company database's WAL stopped: %v; following it again in %s", errorValue, wait)
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(wait):
		}
	}
}

type followingAgain struct {
	lastingWait time.Duration
}

func (again *followingAgain) after(failure error, hasStreamed bool) time.Duration {
	if hasStreamed || !errors.Is(failure, walstream.ErrDatabaseOlderThanTheLog) {
		again.lastingWait = 0
		return followAgainAfter
	}
	again.lastingWait = max(followAgainAfter, min(2*again.lastingWait, longestWaitToFollowAgain))
	return again.lastingWait
}

func followOnce(ctx context.Context, follow followAttempt) (bool, error) {
	attempt, endTheAttempt := context.WithCancel(ctx)
	defer endTheAttempt()
	var hasStreamed atomic.Bool
	errorValue := follow(attempt, func() { hasStreamed.Store(true) })
	return hasStreamed.Load(), errorValue
}

func walFollower(kept keptOffTheBox, layout blueclaw.CompanyHostLayout, progress *box.LogProgress, pieces *walstream.PiecesSinceBaseBackup, keepBaseBackups func()) walstream.Follower {
	return walstream.Follower{
		ReplicationConnection: walstream.ReplicationConnection(layout),
		KeptFor: func(systemID string) walstream.Keeper {
			return walstream.KeptPieces{Destination: kept.destination, SystemID: systemID, Counted: pieces}
		},
		OnStreaming: func(ctx context.Context) error {
			if errorValue := walstream.RequireTheStandby(ctx, walstream.DatabaseConnection(layout)); errorValue != nil {
				return errorValue
			}
			keepBaseBackups()
			return nil
		},
		Progress: progress,
	}
}

func releaseTheWALFollower() error {
	layout, errorValue := companyhost.LayoutOfThisMachine()
	if errorValue != nil {
		return errorValue
	}
	return walstream.ReleaseTheStandby(context.Background(), walstream.DatabaseConnection(layout))
}

func keepNoWAL(ctx context.Context, layout blueclaw.CompanyHostLayout) error {
	if errorValue := walstream.ReleaseTheStandby(ctx, walstream.DatabaseConnection(layout)); errorValue != nil {
		return errorValue
	}
	<-ctx.Done()
	return nil
}

func rebuildTheDatabaseFromKeptWAL(kept keptOffTheBox) func(dataDirectoryPath string) error {
	return func(dataDirectoryPath string) error {
		adopted, errorValue := adoptTheLiveDatabase(kept, dataDirectoryPath)
		if errorValue == nil {
			fmt.Printf("  the live copy of the database, kept from %s, caught up with %d pieces of kept WAL to %s\n", adopted.BaseBackup, adopted.Pieces, adopted.Through)
			return nil
		}
		if !errors.Is(errorValue, walstream.ErrNoLiveDatabase) {
			fmt.Printf("  the live copy of the database could not be used, so it is rebuilt: %v\n", errorValue)
		}
		cache := offsite.ChunkCache{DirectoryPath: filepath.Join(blueclaw.CompanyHostBackupsPath, "base-chunks")}
		defer os.RemoveAll(cache.DirectoryPath)
		rebuilt, errorValue := walstream.RebuildDataDirectory(context.Background(), kept.destination, kept.keyring, cache, dataDirectoryPath)
		if errors.Is(errorValue, walstream.ErrNoBaseBackup) {
			return companyhost.ErrNoKeptWAL
		}
		if errorValue != nil {
			return errorValue
		}
		fmt.Printf("  the database was rebuilt from %s and %d pieces of kept WAL, to %s\n", rebuilt.BaseBackup.Name, rebuilt.Pieces, rebuilt.ReplaysTo)
		return nil
	}
}
