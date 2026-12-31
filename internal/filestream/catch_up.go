package filestream

import (
	"context"
	"errors"
	"io/fs"
	"log"
	"maps"
	"path/filepath"
	"strings"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/hostbackup"
)

const catchUpMargin = time.Minute

func (state *following) catchUp(ctx context.Context) error {
	if state.entriesKept > fullEntryAfter {
		return state.startFullEntry(ctx)
	}
	entries, errorValue := state.Journal.EntriesAfter(ctx, state.Keyring, 0)
	if errors.Is(errorValue, ErrNoFullEntry) {
		return state.startFullEntry(ctx)
	}
	if errorValue != nil {
		return errorValue
	}
	if len(UpToTheFirstGap(entries, 0)) < len(entries) {
		log.Printf("the file journal skips a number after its newest full entry, as when a full entry was cut off; a box following it would stop there, so the whole tree is kept again")
		return state.startFullEntry(ctx)
	}
	held, isNamed := namesHeldBy(entries)
	if !isNamed {
		log.Printf("the file journal does not name every file it holds, as an earlier release kept it, so the whole tree is kept again")
		return state.startFullEntry(ctx)
	}
	for _, entry := range entries {
		for _, identifier := range entry.Chunks {
			state.referenced[identifier] = true
		}
	}
	state.lastFull = entries[0].CreatedAt
	changed, errorValue := changedWhileNothingFollowed(state.Roots, entries[len(entries)-1].CreatedAt.Add(-catchUpMargin), held)
	if errorValue != nil {
		return errorValue
	}
	if len(changed) > 0 {
		if errorValue := state.keepChanges(ctx, changed); errorValue != nil {
			return errorValue
		}
	}
	if state.isAFullEntryDue() {
		return state.startFullEntry(ctx)
	}
	return nil
}

func changedWhileNothingFollowed(roots []hostbackup.FileRoot, since time.Time, held heldNames) (map[string]Change, error) {
	changed := map[string]Change{}
	for _, root := range roots {
		present := map[string]bool{}
		errorValue := visitWhatIsKept(root, func(relative string, information fs.FileInfo) {
			change := Change{Root: root, Relative: relative}.toTheWholeDatabase()
			name := change.archivedName()
			present[name] = true
			isReplaced := change.Relative == relative && held.hasAnotherFileAs(name, information)
			if !held.has(name) || isReplaced || lastChangeOf(information).After(since) {
				changed[name] = change
			}
		})
		if errorValue != nil {
			return nil, errorValue
		}
		if len(present) > 0 {
			maps.Copy(changed, goneFrom(root, held, present))
		}
	}
	return changed, nil
}

func goneFrom(root hostbackup.FileRoot, held heldNames, present map[string]bool) map[string]Change {
	gone := map[string]Change{}
	for name := range held {
		relative, isInside := strings.CutPrefix(name, root.Role+"/")
		if isInside && !present[name] && !root.Excludes(relative) {
			gone[name] = Change{Root: root, Relative: relative}
		}
	}
	return gone
}

func visitWhatIsKept(root hostbackup.FileRoot, visit func(relative string, information fs.FileInfo)) error {
	return filepath.WalkDir(root.Path, func(filePath string, entry fs.DirEntry, walkError error) error {
		if errors.Is(walkError, fs.ErrNotExist) {
			return nil
		}
		if walkError != nil {
			return walkError
		}
		relative, errorValue := filepath.Rel(root.Path, filePath)
		if errorValue != nil || relative == "." {
			return errorValue
		}
		relative = filepath.ToSlash(relative)
		if root.Excludes(relative) {
			if entry.IsDir() {
				return filepath.SkipDir
			}
			return nil
		}
		information, errorValue := entry.Info()
		if errors.Is(errorValue, fs.ErrNotExist) {
			return nil
		}
		if errorValue != nil {
			return errorValue
		}
		visit(relative, information)
		return nil
	})
}
