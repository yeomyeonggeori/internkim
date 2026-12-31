package filestream

import (
	"context"
	"io"
	"io/fs"
	"maps"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/hostbackup"
	"github.com/yeomyeonggeori/internkim/internal/offsite"
)

func TestWhatChangedWhileNothingFollowedIsInTheReplay(t *testing.T) {
	for _, meanwhile := range []struct {
		what    string
		happens func(t *testing.T, rootPath string)
	}{
		{"nothing changed", func(*testing.T, string) {}},
		{"a file was deleted", func(t *testing.T, rootPath string) { remove(t, filepath.Join(rootPath, "notes/first")) }},
		{"a directory was deleted", func(t *testing.T, rootPath string) { remove(t, filepath.Join(rootPath, "notes")) }},
		{"a directory was moved", func(t *testing.T, rootPath string) {
			move(t, filepath.Join(rootPath, "notes"), filepath.Join(rootPath, "archive"))
		}},
		{"a directory took the place of another that held a file of the same name", func(t *testing.T, rootPath string) {
			remove(t, filepath.Join(rootPath, "site"))
			move(t, filepath.Join(rootPath, "site being made"), filepath.Join(rootPath, "site"))
		}},
		{"a directory was moved out and linked back", func(t *testing.T, rootPath string) {
			movedOut := filepath.Join(t.TempDir(), "notes")
			move(t, filepath.Join(rootPath, "notes"), movedOut)
			if errorValue := os.Symlink(movedOut, filepath.Join(rootPath, "notes")); errorValue != nil {
				t.Fatal(errorValue)
			}
		}},
		{"a file took the place of a directory", func(t *testing.T, rootPath string) {
			remove(t, filepath.Join(rootPath, "notes"))
			writeText(t, filepath.Join(rootPath, "notes"), "one file now")
		}},
		{"a file kept by a change was deleted", func(t *testing.T, rootPath string) { remove(t, filepath.Join(rootPath, "note")) }},
		{"a deleted file was written again", func(t *testing.T, rootPath string) {
			writeText(t, filepath.Join(rootPath, "deleted before/first"), "back again")
		}},
		{"a directory was moved to the name of a deleted one", func(t *testing.T, rootPath string) {
			move(t, filepath.Join(rootPath, "notes"), filepath.Join(rootPath, "deleted before"))
		}},
	} {
		t.Run(meanwhile.what, func(t *testing.T) {
			follower := aFollower(t, &keptObjects{objects: map[string][]byte{}})
			rootPath := follower.Roots[0].Path
			for age, name := range []string{"notes/first", "notes/deep/second", "deleted before/first", "site/index", "site being made/index"} {
				writeText(t, filepath.Join(rootPath, name), "written as "+name)
				modifyHoursAgo(t, filepath.Join(rootPath, name), age+1)
			}
			state := startedWithItsFullEntryKept(t, follower)
			keepOneChange(t, state, 1)
			remove(t, filepath.Join(rootPath, "deleted before"))
			keepAsSeen(t, state, "deleted before")
			dateTheJournalNow(t, state)

			meanwhile.happens(t, rootPath)
			if _, errorValue := follower.start(context.Background()); errorValue != nil {
				t.Fatal(errorValue)
			}

			if replayed, present := treeReplayed(t, follower), treeAt(t, rootPath); !maps.Equal(replayed, present) {
				t.Fatalf("the replay holds %v, and the box holds %v", replayed, present)
			}
		})
	}
}

func TestAStartThatFindsNothingChangedKeepsNoEntry(t *testing.T) {
	kept := &keptObjects{objects: map[string][]byte{}}
	follower := aFollower(t, kept)
	rememberFacts(t, aLiveDatabase(t, filepath.Join(follower.Roots[0].Path, "memory.db")), 0, 3)
	writeText(t, filepath.Join(follower.Roots[0].Path, "notes/first"), "written")
	state := startedWithItsFullEntryKept(t, follower)
	dateTheJournalNow(t, state)
	entries := kept.journalEntries()

	if _, errorValue := follower.start(context.Background()); errorValue != nil {
		t.Fatal(errorValue)
	}

	if found := kept.journalEntries(); found != entries {
		t.Fatalf("the journal went from %d to %d entries over a tree nobody touched", entries, found)
	}
}

func TestABoxThatTookTheCompanyOverKeepsNoReplayedFileAgain(t *testing.T) {
	kept := &keptObjects{objects: map[string][]byte{}}
	earlier := aFollower(t, kept)
	notePath := filepath.Join(earlier.Roots[0].Path, "notes/first")
	writeText(t, notePath, "written by the box before")
	modifyHoursAgo(t, notePath, 1)
	state := startedWithItsFullEntryKept(t, earlier)
	taking := earlier
	taking.Roots = []hostbackup.FileRoot{{Role: earlier.Roots[0].Role, Path: t.TempDir()}}
	replayOnto(t, taking)
	dateTheJournalNow(t, state)
	entries := kept.journalEntries()

	if _, errorValue := taking.start(context.Background()); errorValue != nil {
		t.Fatal(errorValue)
	}

	if found := kept.journalEntries(); found != entries {
		t.Fatalf("the journal went from %d to %d entries on a box that holds exactly what it replayed", entries, found)
	}
}

func TestARootThatIsMissingOrEmptyTakesNothingOutOfTheJournal(t *testing.T) {
	for _, isEmpty := range []bool{true, false} {
		kept := &keptObjects{objects: map[string][]byte{}}
		follower := aFollower(t, kept)
		rootPath := follower.Roots[0].Path
		writeText(t, filepath.Join(rootPath, "notes/first"), "written")
		state := startedWithItsFullEntryKept(t, follower)
		dateTheJournalNow(t, state)
		entries := kept.journalEntries()

		move(t, rootPath, rootPath+"-not-mounted")
		if isEmpty {
			if errorValue := os.Mkdir(rootPath, 0o700); errorValue != nil {
				t.Fatal(errorValue)
			}
		}
		if _, errorValue := follower.start(context.Background()); errorValue != nil {
			t.Fatal(errorValue)
		}

		if found := kept.journalEntries(); found != entries {
			t.Fatalf("the journal went from %d to %d entries when its root was not there, empty: %v", entries, found, isEmpty)
		}
	}
}

func TestAJournalAnEarlierReleaseKeptWithoutNamesIsKeptAgainWhole(t *testing.T) {
	kept := &keptObjects{objects: map[string][]byte{}}
	follower := aFollower(t, kept)
	state := startedWithItsFullEntryKept(t, follower)
	if errorValue := follower.Journal.Keep(context.Background(), Entry{Version: entryVersion, Sequence: state.next, CreatedAt: time.Now()}); errorValue != nil {
		t.Fatal(errorValue)
	}

	restarted, errorValue := follower.start(context.Background())

	if errorValue != nil {
		t.Fatal(errorValue)
	}
	if restarted.fullEntry == nil {
		t.Fatal("a journal that does not say what it holds was taken as it was, so a file deleted since would come back")
	}
	landTheFullEntry(t, restarted)
}

const coarsestFileClock = 20 * time.Millisecond

func dateTheJournalNow(t *testing.T, state *following) {
	t.Helper()
	latest := Entry{Version: entryVersion, Sequence: state.next, CreatedAt: time.Now().Add(catchUpMargin), Names: []hostbackup.ArchivedName{}}
	kept, errorValue := state.keepFiles(state.uploader, func(output io.Writer, snapshots hostbackup.Snapshotter) (hostbackup.FilesReport, error) {
		return hostbackup.WriteEntries(output, nil, snapshots)
	})
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	latest.Chunks, latest.Size, latest.SHA256 = kept.Chunks, kept.Size, kept.SHA256
	if errorValue := state.Journal.Keep(context.Background(), latest); errorValue != nil {
		t.Fatal(errorValue)
	}
	time.Sleep(coarsestFileClock)
}

func treeReplayed(t *testing.T, follower Follower) map[string]string {
	t.Helper()
	follower.Roots = []hostbackup.FileRoot{{Role: follower.Roots[0].Role, Path: t.TempDir()}}
	replayOnto(t, follower)
	return treeAt(t, follower.Roots[0].Path)
}

func replayOnto(t *testing.T, follower Follower) {
	t.Helper()
	root := follower.Roots[0]
	cache := offsite.ChunkCache{DirectoryPath: filepath.Join(t.TempDir(), "file-chunks")}
	if _, errorValue := follower.Journal.Replay(context.Background(), follower.Keyring, cache, func(entry Entry, contents io.Reader) error {
		for _, removed := range entry.Removed {
			remove(t, filepath.Join(root.Path, strings.TrimPrefix(removed, root.Role+"/")))
		}
		_, errorValue := hostbackup.ExtractFiles(contents, follower.Roots)
		return errorValue
	}); errorValue != nil {
		t.Fatal(errorValue)
	}
}

func treeAt(t *testing.T, directoryPath string) map[string]string {
	t.Helper()
	tree := map[string]string{}
	if errorValue := filepath.WalkDir(directoryPath, func(filePath string, entry fs.DirEntry, walkError error) error {
		if walkError != nil || entry.IsDir() {
			tree[strings.TrimPrefix(filePath, directoryPath)] = "a directory"
			return walkError
		}
		if entry.Type()&fs.ModeSymlink != 0 {
			target, errorValue := os.Readlink(filePath)
			tree[strings.TrimPrefix(filePath, directoryPath)] = "a link to " + target
			return errorValue
		}
		contents, errorValue := os.ReadFile(filePath)
		tree[strings.TrimPrefix(filePath, directoryPath)] = string(contents)
		return errorValue
	}); errorValue != nil {
		t.Fatal(errorValue)
	}
	return tree
}

func writeText(t *testing.T, filePath, contents string) {
	t.Helper()
	if errorValue := os.MkdirAll(filepath.Dir(filePath), 0o700); errorValue != nil {
		t.Fatal(errorValue)
	}
	if errorValue := os.WriteFile(filePath, []byte(contents), 0o600); errorValue != nil {
		t.Fatal(errorValue)
	}
}

func modifyHoursAgo(t *testing.T, filePath string, hours int) {
	t.Helper()
	modifiedAt := time.Now().Add(-time.Duration(hours) * time.Hour)
	if errorValue := os.Chtimes(filePath, modifiedAt, modifiedAt); errorValue != nil {
		t.Fatal(errorValue)
	}
}

func remove(t *testing.T, path string) {
	t.Helper()
	if errorValue := os.RemoveAll(path); errorValue != nil {
		t.Fatal(errorValue)
	}
}

func move(t *testing.T, from, to string) {
	t.Helper()
	if errorValue := os.Rename(from, to); errorValue != nil {
		t.Fatal(errorValue)
	}
}
