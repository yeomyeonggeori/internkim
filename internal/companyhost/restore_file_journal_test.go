package companyhost

import (
	"archive/tar"
	"bytes"
	"io"
	"os"
	"path/filepath"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/hostbackup"
)

type journalEntry struct {
	isFull  bool
	removed []string
	files   map[string]string
}

func tarOf(t *testing.T, files map[string]string) io.Reader {
	t.Helper()
	var buffer bytes.Buffer
	writer := tar.NewWriter(&buffer)
	for name, contents := range files {
		if errorValue := writer.WriteHeader(&tar.Header{Name: name, Mode: 0o644, Size: int64(len(contents)), Typeflag: tar.TypeReg}); errorValue != nil {
			t.Fatal(errorValue)
		}
		writer.Write([]byte(contents))
	}
	writer.Close()
	return &buffer
}

func TestATakeOverReplaysTheFileJournalOverTheSnapshot(t *testing.T) {
	workspace := t.TempDir()
	os.WriteFile(filepath.Join(workspace, "from-the-snapshot.txt"), []byte("stale"), 0o644)
	entries := []journalEntry{
		{isFull: true, files: map[string]string{"workspace/report.txt": "first", "workspace/doomed.txt": "soon gone"}},
		{removed: []string{"workspace/doomed.txt"}, files: map[string]string{"workspace/report.txt": "second", "workspace/last.txt": "written last"}},
	}
	replayed(t, workspace, entries)
	for name, want := range map[string]string{"report.txt": "second", "last.txt": "written last"} {
		got, errorValue := os.ReadFile(filepath.Join(workspace, name))
		if errorValue != nil || string(got) != want {
			t.Errorf("%s holds %q (%v), want %q", name, got, errorValue, want)
		}
	}
	for _, gone := range []string{"doomed.txt", "from-the-snapshot.txt"} {
		if _, errorValue := os.Stat(filepath.Join(workspace, gone)); !os.IsNotExist(errorValue) {
			t.Errorf("%s survived the replay", gone)
		}
	}
}

func TestATakeOverOwnsOnlyWhatTheFileJournalLeft(t *testing.T) {
	workspace := resolvedTemporaryDirectory(t)
	entries := []journalEntry{
		{files: map[string]string{"workspace/memory.db-wal": "checkpointed soon", "workspace/notes/draft.txt": "dropped with its folder", "workspace/kept.txt": "stays"}},
		{removed: []string{"workspace/memory.db-wal", "workspace/notes"}},
	}
	extracted := replayed(t, workspace, entries)
	if paths := pathsOf(extracted.Unresolved); len(paths) != 1 || paths[0] != filepath.Join(workspace, "kept.txt") {
		t.Errorf("left to own once the people exist: %v, want only kept.txt", paths)
	}
	if _, errorValue := ownWhatThePeopleOwn(extracted.Unresolved); errorValue != nil {
		t.Errorf("owning what the journal left: %v", errorValue)
	}
}

func TestADatabaseIsNeverJoinedToALogTheJournalKeptApartFromIt(t *testing.T) {
	workspace := resolvedTemporaryDirectory(t)
	databaseAt := func(moment string) string { return "SQLite format 3\x00" + moment }
	entries := []journalEntry{
		{isFull: true, files: map[string]string{"workspace/memory.db": databaseAt("the full entry")}},
		{files: map[string]string{"workspace/memory.db-wal": "pages of another copy", "workspace/travel-journal": "a person's own file"}},
	}

	extracted := replayed(t, workspace, entries)

	if _, errorValue := os.Stat(filepath.Join(workspace, "memory.db-wal")); !os.IsNotExist(errorValue) {
		t.Error("a log kept apart from its database was restored beside it")
	}
	if len(extracted.LogsLeftOut) != 1 {
		t.Errorf("the restore reports %v left out, want the one log", extracted.LogsLeftOut)
	}
	if held, _ := os.ReadFile(filepath.Join(workspace, "travel-journal")); string(held) != "a person's own file" {
		t.Errorf("a file that only ends like a database's log holds %q", held)
	}
}

func TestADatabaseReplacedInAReplayLosesTheLogsOfTheOneBefore(t *testing.T) {
	workspace := resolvedTemporaryDirectory(t)
	entries := []journalEntry{
		{isFull: true, files: map[string]string{"workspace/memory.db-wal": "written before its database"}},
		{files: map[string]string{"workspace/memory.db": "SQLite format 3\x00a later copy that already holds its log"}},
	}

	extracted := replayed(t, workspace, entries)

	if _, errorValue := os.Stat(filepath.Join(workspace, "memory.db-wal")); !os.IsNotExist(errorValue) {
		t.Error("the log of the database before survived beside the one that replaced it")
	}
	if paths := pathsOf(extracted.Unresolved); len(paths) != 1 || paths[0] != filepath.Join(workspace, "memory.db") {
		t.Errorf("left to own once the people exist: %v, want only the database", paths)
	}
}

func TestAFullFileJournalEntryLeavesNothingEarlierToOwn(t *testing.T) {
	workspace := resolvedTemporaryDirectory(t)
	entries := []journalEntry{
		{files: map[string]string{"workspace/before.txt": "emptied"}},
		{isFull: true, files: map[string]string{"workspace/after.txt": "stays"}},
	}
	extracted := replayed(t, workspace, entries)
	if paths := pathsOf(extracted.Unresolved); len(paths) != 1 || paths[0] != filepath.Join(workspace, "after.txt") {
		t.Errorf("left to own once the people exist: %v, want only after.txt", paths)
	}
}

func replayed(t *testing.T, workspace string, entries []journalEntry) hostbackup.ExtractionReport {
	t.Helper()
	return replayedOnto(t, []hostbackup.FileRoot{{Role: "workspace", Path: workspace}}, entries)
}

func replayedOnto(t *testing.T, roots []hostbackup.FileRoot, entries []journalEntry) hostbackup.ExtractionReport {
	t.Helper()
	var extracted hostbackup.ExtractionReport
	apply := ApplyingTheFileJournalOnto(roots, &extracted)
	for _, entry := range entries {
		if errorValue := apply(entry.isFull, entry.removed, tarOf(t, entry.files)); errorValue != nil {
			t.Fatal(errorValue)
		}
	}
	return extracted
}

func resolvedTemporaryDirectory(t *testing.T) string {
	t.Helper()
	directory, errorValue := filepath.EvalSymlinks(t.TempDir())
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	return directory
}

func pathsOf(ownerships []hostbackup.Ownership) []string {
	paths := []string{}
	for _, ownership := range ownerships {
		paths = append(paths, ownership.Path)
	}
	return paths
}

func TestTheFileJournalNeverRemovesOutsideItsRoot(t *testing.T) {
	for _, name := range []string{"workspace/../escape", "workspace/", "nowhere/file", "workspace"} {
		if _, _, errorValue := removeArchived([]hostbackup.FileRoot{{Role: "workspace", Path: t.TempDir()}}, name); errorValue == nil {
			t.Errorf("%q was removed", name)
		}
	}
}

func TestAFullEntryEmptiesTheRootsButLeavesWhatThisBoxKeepsUntouched(t *testing.T) {
	state := resolvedTemporaryDirectory(t)
	for _, name := range []string{"box/identity.json", ".file-journal-barrier/marker", "companies/earlier/connection.json", "media/.vgwlocks/lock"} {
		if errorValue := os.MkdirAll(filepath.Dir(filepath.Join(state, name)), 0o700); errorValue != nil {
			t.Fatal(errorValue)
		}
		if errorValue := os.WriteFile(filepath.Join(state, name), []byte("before"), 0o600); errorValue != nil {
			t.Fatal(errorValue)
		}
	}
	if errorValue := os.Symlink(filepath.Join(state, "companies", "earlier"), filepath.Join(state, "current")); errorValue != nil {
		t.Fatal(errorValue)
	}
	roots := []hostbackup.FileRoot{{Role: "state", Path: state, Excluded: []string{"media/.vgwlocks"}, KeptByThisBox: []string{"box", "current", ".file-journal-barrier"}}}
	entries := []journalEntry{
		{isFull: true, files: map[string]string{"state/companies/held/connection.json": "the holder's", "state/current": "an earlier holder journaled its own link"}},
		{removed: []string{"state/box", "state/current"}},
	}

	replayedOnto(t, roots, entries)

	if target, errorValue := os.Readlink(filepath.Join(state, "current")); errorValue != nil || target != filepath.Join(state, "companies", "earlier") {
		t.Errorf("this box's own link to the company it runs reads %q (%v)", target, errorValue)
	}
	for name, wanted := range map[string]string{"box/identity.json": "before", ".file-journal-barrier/marker": "before", "companies/held/connection.json": "the holder's"} {
		held, errorValue := os.ReadFile(filepath.Join(state, name))
		if errorValue != nil || string(held) != wanted {
			t.Errorf("%s holds %q (%v), want %q", name, held, errorValue, wanted)
		}
	}
	for _, gone := range []string{"companies/earlier", "media/.vgwlocks"} {
		if _, errorValue := os.Lstat(filepath.Join(state, gone)); !os.IsNotExist(errorValue) {
			t.Errorf("%s survived a full entry that does not hold it", gone)
		}
	}
}
