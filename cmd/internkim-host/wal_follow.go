package main

import (
	"context"
	"errors"
	"fmt"
	"os"
	"os/signal"
	"path/filepath"
	"syscall"

	"github.com/yeomyeonggeori/internkim/internal/companyhost"
	"github.com/yeomyeonggeori/internkim/internal/offsite"
	"github.com/yeomyeonggeori/internkim/internal/runtime/blueclaw"
	"github.com/yeomyeonggeori/internkim/internal/walstream"
)

const (
	releaseVerb                   = "release"
	walBarrierSocketMode          = 0o600
	walBarrierSocketDirectoryMode = 0o700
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
	if errorValue := makeTheSocketDirectory(layout.WALBarrierSocketPath(), walBarrierSocketDirectoryMode); errorValue != nil {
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
	barrier := walstream.NewBarrier()
	ended := make(chan error, 2)
	go func() {
		ended <- barrier.Serve(following, layout.WALBarrierSocketPath(), walBarrierSocketMode)
	}()
	go func() {
		ended <- walFollower(kept, layout, barrier).Run(following)
	}()
	first := <-ended
	stop()
	<-ended
	return first
}

func walFollower(kept keptOffTheBox, layout blueclaw.CompanyHostLayout, barrier *walstream.Barrier) walstream.Follower {
	pieces := walstream.NewPiecesSinceBaseBackup()
	return walstream.Follower{
		ReplicationConnection: walstream.ReplicationConnection(layout),
		KeptFor: func(systemID string) walstream.Keeper {
			return walstream.KeptPieces{Destination: kept.destination, SystemID: systemID, Counted: pieces}
		},
		OnStreaming: func(ctx context.Context) error {
			if errorValue := walstream.RequireTheStandby(ctx, walstream.DatabaseConnection(layout)); errorValue != nil {
				return errorValue
			}
			go walstream.KeepBaseBackups(ctx, walstream.ReplicationConnection(layout), kept.destination, kept.keyring, companyhost.PackageVersion, pieces)
			return nil
		},
		Barrier: barrier,
	}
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
