package main

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log"
	"os"
	"os/signal"
	"path/filepath"
	"syscall"

	"github.com/yeomyeonggeori/internkim/internal/box"
	"github.com/yeomyeonggeori/internkim/internal/companyhost"
	"github.com/yeomyeonggeori/internkim/internal/filestream"
	"github.com/yeomyeonggeori/internkim/internal/hostbackup"
	"github.com/yeomyeonggeori/internkim/internal/offsite"
	"github.com/yeomyeonggeori/internkim/internal/runtime/blueclaw"
)

const (
	fileJournalSocketMode          = 0o666
	fileJournalSocketDirectoryMode = 0o755
)

func runFileFollow(arguments []string) error {
	if len(arguments) != 0 {
		return fmt.Errorf("file-follow takes no arguments")
	}
	if errorValue := companyhost.RequireAdministrator(); errorValue != nil {
		return errorValue
	}
	layout, errorValue := companyhost.LayoutOfThisMachine()
	if errorValue != nil {
		return errorValue
	}
	if errorValue := makeTheSocketDirectory(layout.FileJournalSocketPath(), fileJournalSocketDirectoryMode); errorValue != nil {
		return errorValue
	}
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGTERM, os.Interrupt)
	defer stop()
	return keepWhatThisBoxKeeps(ctx, func(_, watched context.Context, kept keptOffTheBox) error {
		return serveTheFileJournal(watched, kept, layout, layout.FileJournalSocketPath())
	})
}

func makeTheSocketDirectory(socketPath string, mode os.FileMode) error {
	directoryPath := filepath.Dir(socketPath)
	if errorValue := os.MkdirAll(directoryPath, mode); errorValue != nil {
		return fmt.Errorf("making %s for the barrier at %s: %w", directoryPath, socketPath, errorValue)
	}
	return os.Chmod(directoryPath, mode)
}

func serveTheFileJournal(ctx context.Context, kept keptOffTheBox, layout blueclaw.CompanyHostLayout, socketPath string) error {
	if !kept.holdsTheCompanyKey {
		return filestream.NewUnjournaledBarrier().Serve(ctx, socketPath, fileJournalSocketMode)
	}
	barrier := filestream.NewBarrier(blueclaw.CompanyHostStateRoot, companyhost.BarrierRole)
	if errorValue := barrier.Prepare(); errorValue != nil {
		return errorValue
	}
	serving := make(chan error, 1)
	go func() {
		serving <- barrier.Serve(ctx, socketPath, fileJournalSocketMode)
	}()
	following := make(chan error, 1)
	go func() {
		following <- filestream.Follower{
			Roots:                companyhost.JournaledFileRoots(layout, filestream.BarrierDirectoryName),
			Journal:              filestream.Journal{Destination: kept.destination},
			Keyring:              kept.keyring,
			ScratchDirectoryPath: blueclaw.CompanyHostBackupsPath,
			Barrier:              barrier,
		}.Run(ctx)
	}()
	select {
	case errorValue := <-serving:
		return errorValue
	case errorValue := <-following:
		return errorValue
	}
}

const followedFileJournalName = "file-journal-followed.json"

type fileJournalFollowing struct {
	roots            []hostbackup.FileRoot
	followed         filestream.Followed
	cache            offsite.ChunkCache
	projectThePeople func(unresolved []hostbackup.Ownership) ([]hostbackup.Ownership, error)
}

func thisBoxFollowedFileJournal() filestream.Followed {
	return filestream.Followed{Path: filepath.Join(blueclaw.CompanyHostBoxStatePath, followedFileJournalName)}
}

func thisBoxFileJournalFollowing() (fileJournalFollowing, error) {
	layout, errorValue := companyhost.LayoutOfThisMachine()
	if errorValue != nil {
		return fileJournalFollowing{}, errorValue
	}
	return fileJournalFollowing{
		roots:    companyhost.JournaledFileRoots(layout, filestream.BarrierDirectoryName),
		followed: thisBoxFollowedFileJournal(),
		cache:    offsite.ChunkCache{DirectoryPath: filepath.Join(blueclaw.CompanyHostBackupsPath, "file-chunks")},
		projectThePeople: func(unresolved []hostbackup.Ownership) ([]hostbackup.Ownership, error) {
			return companyhost.ProjectThePeople(thisComputer{}, unresolved, os.Stdout)
		},
	}, nil
}

func followTheFileJournalUntilStopped(ctx context.Context, latest latestSession) {
	for {
		session, keyring := latest()
		kept := keptOffTheBox{destination: companyDestinationOf(session), keyring: keyring, holdsTheCompanyKey: true}
		if errorValue := followTheFileJournalOnce(ctx, kept); errorValue != nil && ctx.Err() == nil {
			log.Printf("following the company's file journal: %v; trying again in %s", errorValue, followedEvery)
		}
		if !waitToFollowAgain(ctx, followedEvery) {
			return
		}
	}
}

func followTheFileJournalOnce(ctx context.Context, kept keptOffTheBox) error {
	following, errorValue := thisBoxFileJournalFollowing()
	if errorValue != nil {
		return errorValue
	}
	return following.catchUp(ctx, kept)
}

func (following fileJournalFollowing) catchUp(ctx context.Context, kept keptOffTheBox) error {
	companyID := kept.destination.CompanyID
	applied := following.followed.Sequence(companyID)
	journal := filestream.Journal{Destination: kept.destination}
	entries, errorValue := journal.EntriesAfter(ctx, kept.keyring, applied)
	if errors.Is(errorValue, filestream.ErrNoFullEntry) {
		return nil
	}
	if errorValue != nil {
		return errorValue
	}
	entries = filestream.UpToTheFirstGap(entries, applied)
	if len(entries) == 0 {
		return nil
	}
	var extracted hostbackup.ExtractionReport
	if errorValue := following.apply(ctx, journal, kept.keyring, entries, companyhost.ApplyingTheFileJournalOnto(following.roots, &extracted)); errorValue != nil {
		return errorValue
	}
	unresolved, errorValue := following.projectThePeople(extracted.Unresolved)
	if errorValue != nil {
		return errorValue
	}
	if len(unresolved) > 0 {
		log.Printf("%d files the company's file journal holds belong to accounts its roster does not name, so root owns them", len(unresolved))
	}
	return following.followed.Keep(companyID, entries[len(entries)-1].Sequence)
}

func (following fileJournalFollowing) forTheTakeOver(kept keptOffTheBox) companyhost.FileJournal {
	return companyhost.FileJournal{
		Roots: following.roots,
		Replay: func(fromTheNewestFull bool, apply companyhost.FileJournalApplier) (int, error) {
			applied := following.followed.Sequence(kept.destination.CompanyID)
			if fromTheNewestFull {
				applied = 0
			}
			journal := filestream.Journal{Destination: kept.destination}
			entries, errorValue := journal.EntriesAfter(context.Background(), kept.keyring, applied)
			if errors.Is(errorValue, filestream.ErrNoFullEntry) {
				return 0, companyhost.ErrNoFileJournal
			}
			if errorValue != nil {
				return 0, errorValue
			}
			return len(entries), following.apply(context.Background(), journal, kept.keyring, entries, apply)
		},
	}
}

func (following fileJournalFollowing) apply(ctx context.Context, journal filestream.Journal, keyring box.Keyring, entries []filestream.Entry, apply companyhost.FileJournalApplier) error {
	defer os.RemoveAll(following.cache.DirectoryPath)
	return journal.Apply(ctx, keyring, following.cache, entries, func(entry filestream.Entry, contents io.Reader) error {
		return apply(entry.IsFull, entry.Removed, contents)
	})
}
