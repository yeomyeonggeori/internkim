package companyhost

import (
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"syscall"

	"github.com/yeomyeonggeori/internkim/internal/hostbackup"
)

var ErrNoFileJournal = errors.New("the company keeps no file journal to replay")

type FileJournalApplier func(isFull bool, removed []string, contents io.Reader) error

type FileJournalReplay func(fromTheNewestFull bool, apply FileJournalApplier) (int, error)

type FileJournal struct {
	Roots   []hostbackup.FileRoot
	Unowned []hostbackup.Ownership
	Replay  FileJournalReplay
}

func ProjectThePeople(machine Machine, unresolved []hostbackup.Ownership, progress io.Writer) ([]hostbackup.Ownership, error) {
	platform, errorValue := ThisMachine()
	if errorValue != nil {
		return nil, errorValue
	}
	return projectThePeople(platform, machine, unresolved, progress)
}

func projectThePeople(platform companyHostPlatform, machine Machine, unresolved []hostbackup.Ownership, progress io.Writer) ([]hostbackup.Ownership, error) {
	if errorValue := recreateThePeople(platform, machine, progress); errorValue != nil {
		return nil, errorValue
	}
	return ownWhatThePeopleOwn(unresolved)
}

func replayTheFileJournalOnto(source restoreSource, journal FileJournal, extracted *hostbackup.ExtractionReport, progress io.Writer) error {
	if journal.Replay == nil {
		return nil
	}
	isOverAnArchive := source.archive != nil
	if !isOverAnArchive {
		extracted.Unresolved = append(extracted.Unresolved, journal.Unowned...)
	}
	replayed, errorValue := journal.Replay(isOverAnArchive, ApplyingTheFileJournalOnto(journal.Roots, extracted))
	switch {
	case errors.Is(errorValue, ErrNoFileJournal) && isOverAnArchive:
		fmt.Fprintln(progress, "  the company keeps no file journal yet, so the files are the backup's")
		return nil
	case errorValue != nil:
		return fmt.Errorf("replaying the company's file journal: %w", errorValue)
	}
	fmt.Fprintf(progress, "  replayed %d entries of the company's file journal\n", replayed)
	if len(extracted.LogsLeftOut) > 0 {
		fmt.Fprintf(progress, "  left out %d SQLite logs the journal kept apart from their databases, so what those logs alone held is not restored\n", len(extracted.LogsLeftOut))
	}
	return nil
}

func ApplyingTheFileJournalOnto(roots []hostbackup.FileRoot, extracted *hostbackup.ExtractionReport) FileJournalApplier {
	return func(isFull bool, removed []string, contents io.Reader) error {
		if isFull {
			if errorValue := emptyAllButWhatThisBoxKeeps(roots); errorValue != nil {
				return errorValue
			}
			extracted.Unresolved = nil
		}
		for _, archivedName := range removed {
			removedPath, isRemoved, errorValue := removeArchived(roots, archivedName)
			if errorValue != nil {
				return errorValue
			}
			if isRemoved {
				extracted.Unresolved = ownershipsOutside(extracted.Unresolved, removedPath)
			}
		}
		report, errorValue := hostbackup.ExtractFiles(contents, roots)
		if errorValue != nil {
			return errorValue
		}
		extracted.Files += report.Files
		extracted.Bytes += report.Bytes
		extracted.LogsLeftOut = append(extracted.LogsLeftOut, report.LogsLeftOut...)
		for _, removedPath := range report.LogsRemoved {
			extracted.Unresolved = ownershipsOutside(extracted.Unresolved, removedPath)
		}
		extracted.Unresolved = append(extracted.Unresolved, report.Unresolved...)
		return nil
	}
}

func emptyAllButWhatThisBoxKeeps(roots []hostbackup.FileRoot) error {
	for _, root := range roots {
		if errorValue := emptyAllButWhatItKeeps(root); errorValue != nil {
			return errorValue
		}
	}
	return nil
}

func emptyAllButWhatItKeeps(root hostbackup.FileRoot) error {
	rootPath, errorValue := filepath.EvalSymlinks(root.Path)
	if errors.Is(errorValue, fs.ErrNotExist) {
		return nil
	}
	if errorValue != nil {
		return errorValue
	}
	directories := []string{}
	errorValue = filepath.WalkDir(rootPath, func(entryPath string, entry fs.DirEntry, walkError error) error {
		if walkError != nil || entryPath == rootPath {
			return walkError
		}
		relative, errorValue := filepath.Rel(rootPath, entryPath)
		if errorValue != nil {
			return errorValue
		}
		switch {
		case root.IsKeptByThisBox(filepath.ToSlash(relative)) && entry.IsDir():
			return filepath.SkipDir
		case root.IsKeptByThisBox(filepath.ToSlash(relative)):
			return nil
		case entry.IsDir():
			directories = append(directories, entryPath)
			return nil
		}
		return os.Remove(entryPath)
	})
	if errorValue != nil {
		return errorValue
	}
	return removeTheEmptied(directories)
}

func removeTheEmptied(directories []string) error {
	for _, directoryPath := range slices.Backward(directories) {
		errorValue := os.Remove(directoryPath)
		if errorValue != nil && !errors.Is(errorValue, syscall.ENOTEMPTY) && !errors.Is(errorValue, syscall.EEXIST) {
			return errorValue
		}
	}
	return nil
}

func removeArchived(roots []hostbackup.FileRoot, archivedName string) (string, bool, error) {
	role, relative, isNamed := strings.Cut(archivedName, "/")
	index := slices.IndexFunc(roots, func(root hostbackup.FileRoot) bool { return root.Role == role })
	if !isNamed || index < 0 {
		return "", false, fmt.Errorf("the file journal removes %q, which names no root this restore writes", archivedName)
	}
	cleaned := filepath.Clean(filepath.FromSlash(relative))
	if cleaned == "." || filepath.IsAbs(cleaned) || cleaned == ".." || strings.HasPrefix(cleaned, ".."+string(filepath.Separator)) {
		return "", false, fmt.Errorf("the file journal removes %q, which lies outside its root", archivedName)
	}
	if roots[index].Excludes(filepath.ToSlash(cleaned)) {
		return "", false, nil
	}
	resolvedRoot, errorValue := filepath.EvalSymlinks(roots[index].Path)
	if errorValue != nil {
		return "", false, errorValue
	}
	removedPath := filepath.Join(resolvedRoot, cleaned)
	return removedPath, true, os.RemoveAll(removedPath)
}

func ownershipsOutside(ownerships []hostbackup.Ownership, removedPath string) []hostbackup.Ownership {
	kept := []hostbackup.Ownership{}
	for _, ownership := range ownerships {
		if ownership.Path != removedPath && !strings.HasPrefix(ownership.Path, removedPath+string(filepath.Separator)) {
			kept = append(kept, ownership)
		}
	}
	return kept
}
