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
	"time"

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
	roots             []hostbackup.FileRoot
	followed          filestream.Followed
	cache             offsite.ChunkCache
	projectThePeople  func(unresolved []hostbackup.Ownership) ([]hostbackup.Ownership, error)
	alreadyRead       *filestream.EntriesRead
	stoppedBefore     int64
	waitAfterAFailure time.Duration
	followAgainAt     time.Time
}

const firstWaitAfterAFailedRound = time.Minute

var (
	errFollowedAgainLater = errors.New("the company's file journal is followed again once its wait after a failed round ends")
	errStoppedAtAGap      = errors.New("following the company's file journal stopped before an entry the store does not hold")
)

func thisBoxFollowedFileJournal() filestream.Followed {
	return filestream.Followed{Path: filepath.Join(blueclaw.CompanyHostBoxStatePath, followedFileJournalName)}
}

func thisBoxFileJournalFollowing() (*fileJournalFollowing, error) {
	layout, errorValue := companyhost.LayoutOfThisMachine()
	if errorValue != nil {
		return nil, errorValue
	}
	return &fileJournalFollowing{
		roots:    companyhost.JournaledFileRoots(layout, filestream.BarrierDirectoryName),
		followed: thisBoxFollowedFileJournal(),
		cache:    offsite.ChunkCache{DirectoryPath: filepath.Join(blueclaw.CompanyHostBackupsPath, "file-chunks")},
		projectThePeople: func(unresolved []hostbackup.Ownership) ([]hostbackup.Ownership, error) {
			return companyhost.ProjectThePeople(thisComputer{}, unresolved, os.Stdout)
		},
		alreadyRead: filestream.NewEntriesRead(),
	}, nil
}

func followTheFileJournalUntilStopped(ctx context.Context, latest latestSession) {
	var following *fileJournalFollowing
	for {
		session, keyring := latest()
		kept := keptOffTheBox{destination: companyDestinationOf(session), keyring: keyring, holdsTheCompanyKey: true}
		errorValue := error(nil)
		if following == nil {
			following, errorValue = thisBoxFileJournalFollowing()
		}
		if following != nil {
			errorValue = following.catchUp(ctx, kept)
		}
		if isWorthSaying(ctx, errorValue) {
			log.Printf("following the company's file journal: %v", errorValue)
		}
		if !waitToFollowAgain(ctx, followedEvery) {
			return
		}
	}
}

func isWorthSaying(ctx context.Context, errorValue error) bool {
	if errorValue == nil || ctx.Err() != nil {
		return false
	}
	for _, quiet := range []error{errFollowedAgainLater, errStoppedAtAGap, filestream.ErrNoFullEntry} {
		if errors.Is(errorValue, quiet) {
			return false
		}
	}
	return true
}

func (following *fileJournalFollowing) catchUp(ctx context.Context, kept keptOffTheBox) error {
	if time.Now().Before(following.followAgainAt) {
		return errFollowedAgainLater
	}
	errorValue := following.catchUpOnce(ctx, kept)
	var here failedOnThisBox
	switch {
	case !isWorthSaying(context.Background(), errorValue):
		following.waitAfterAFailure = 0
	case errors.As(errorValue, &here):
		following.waitAfterAFailure = min(max(2*following.waitAfterAFailure, firstWaitAfterAFailedRound), longestWaitAfterFailures)
		following.followAgainAt = time.Now().Add(following.waitAfterAFailure)
	}
	return errorValue
}

type failedOnThisBox struct {
	error
}

func (failure failedOnThisBox) Unwrap() error {
	return failure.error
}

func onThisBox(errorValue error) error {
	if errorValue == nil {
		return nil
	}
	return failedOnThisBox{errorValue}
}

func (following *fileJournalFollowing) catchUpOnce(ctx context.Context, kept keptOffTheBox) error {
	companyID := kept.destination.CompanyID
	position := following.followed.Position(companyID)
	journal := filestream.Journal{Destination: kept.destination, AlreadyRead: following.alreadyRead}
	entries, errorValue := journal.EntriesAfter(ctx, kept.keyring, position.Sequence)
	if errors.Is(errorValue, filestream.ErrNoFullEntry) {
		return errors.Join(errorValue, following.projectWhatIsOwed(companyID, position))
	}
	if errorValue != nil {
		return errorValue
	}
	followed := following.upToTheFirstGap(entries, position.Sequence)
	if len(followed) > 0 {
		extracted := hostbackup.ExtractionReport{Unresolved: position.Unowned}
		if errorValue := following.apply(ctx, journal, kept.keyring, followed, companyhost.ApplyingTheFileJournalOnto(following.roots, &extracted)); errorValue != nil {
			return errorValue
		}
		position = filestream.FollowedPosition{Sequence: followed[len(followed)-1].Sequence, IsProjectionOwed: true, Unowned: extracted.Unresolved}
		if errorValue := following.followed.Keep(companyID, position); errorValue != nil {
			return onThisBox(errorValue)
		}
	}
	if errorValue := following.projectWhatIsOwed(companyID, position); errorValue != nil {
		return errorValue
	}
	if len(followed) < len(entries) {
		return errStoppedAtAGap
	}
	return nil
}

func (following *fileJournalFollowing) upToTheFirstGap(entries []filestream.Entry, applied int64) []filestream.Entry {
	followed := filestream.UpToTheFirstGap(entries, applied)
	if len(followed) == len(entries) {
		following.stoppedBefore = 0
		return followed
	}
	missing := applied + 1
	if len(followed) > 0 {
		missing = followed[len(followed)-1].Sequence + 1
	}
	if missing != following.stoppedBefore {
		log.Printf("following the company's file journal stops before entry %d, which the store does not hold; the entries after it wait until it lands or a newer full entry does", missing)
	}
	following.stoppedBefore = missing
	return followed
}

func (following *fileJournalFollowing) projectWhatIsOwed(companyID string, position filestream.FollowedPosition) error {
	if !position.IsProjectionOwed {
		return nil
	}
	unresolved, errorValue := following.projectThePeople(position.Unowned)
	if errorValue != nil {
		return onThisBox(errorValue)
	}
	if len(unresolved) > 0 {
		log.Printf("%d files the company's file journal holds belong to accounts its roster does not name, so root owns them", len(unresolved))
	}
	return onThisBox(following.followed.Keep(companyID, filestream.FollowedPosition{Sequence: position.Sequence}))
}

func (following *fileJournalFollowing) forTheTakeOver(kept keptOffTheBox) companyhost.FileJournal {
	position := following.followed.Position(kept.destination.CompanyID)
	return companyhost.FileJournal{
		Roots:   following.roots,
		Unowned: position.Unowned,
		Replay: func(fromTheNewestFull bool, apply companyhost.FileJournalApplier) (int, error) {
			applied := position.Sequence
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

func (following *fileJournalFollowing) apply(ctx context.Context, journal filestream.Journal, keyring box.Keyring, entries []filestream.Entry, apply companyhost.FileJournalApplier) error {
	errorValue := journal.Apply(ctx, keyring, following.cache, entries, func(entry filestream.Entry, contents io.Reader) error {
		return onThisBox(apply(entry.IsFull, entry.Removed, contents))
	})
	if errorValue != nil {
		return errorValue
	}
	return onThisBox(os.RemoveAll(following.cache.DirectoryPath))
}
