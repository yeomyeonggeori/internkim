package hostbackup

import (
	"archive/tar"
	"bytes"
	"database/sql"
	"errors"
	"io"
	"os"
	"os/user"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

func writeTree(t *testing.T, root string, files map[string]string) {
	t.Helper()
	for name, contents := range files {
		path := filepath.Join(root, name)
		if errorValue := os.MkdirAll(filepath.Dir(path), 0o755); errorValue != nil {
			t.Fatal(errorValue)
		}
		if errorValue := os.WriteFile(path, []byte(contents), 0o640); errorValue != nil {
			t.Fatal(errorValue)
		}
	}
}

func archiveAndExtract(t *testing.T, roots []FileRoot, destinations []FileRoot) (FilesReport, ExtractionReport) {
	t.Helper()
	var archived bytes.Buffer
	written, errorValue := WriteFiles(&archived, roots, SQLiteSnapshots{ScratchDirectoryPath: t.TempDir()})
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	extracted, errorValue := ExtractFiles(&archived, destinations)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	return written, extracted
}

func TestFilesComeBackUnderTheRootsTheyWereTakenFrom(t *testing.T) {
	source := t.TempDir()
	writeTree(t, source, map[string]string{
		"private/people/a/notes.md":    "a's notes",
		"private/people/a/tmp/scratch": "rebuildable",
		"shared/cache/uv/wheel":        "rebuildable",
		"shared/public/deck.pdf":       "deck",
	})
	if errorValue := os.Symlink("private/people/a/notes.md", filepath.Join(source, "link")); errorValue != nil {
		t.Fatal(errorValue)
	}
	if errorValue := os.Chmod(filepath.Join(source, "shared/public"), 0o2775); errorValue != nil {
		t.Fatal(errorValue)
	}
	destination := filepath.Join(t.TempDir(), "workspace")
	roots := []FileRoot{{Role: "workspace", Path: source, Excluded: []string{"shared/cache", "private/people/*/tmp"}}}
	written, extracted := archiveAndExtract(t, roots, []FileRoot{{Role: "workspace", Path: destination}})

	if written.Files != 2 || extracted.Files != 2 {
		t.Errorf("wrote %d and restored %d files; the two outside the caches are wanted", written.Files, extracted.Files)
	}
	if document, _ := os.ReadFile(filepath.Join(destination, "private/people/a/notes.md")); string(document) != "a's notes" {
		t.Errorf("notes.md came back as %q", document)
	}
	for _, left := range []string{"shared/cache", "private/people/a/tmp"} {
		if _, errorValue := os.Lstat(filepath.Join(destination, left)); errorValue == nil {
			t.Errorf("%s was restored although it is excluded", left)
		}
	}
	if target, _ := os.Readlink(filepath.Join(destination, "link")); target != "private/people/a/notes.md" {
		t.Errorf("the symlink points at %q", target)
	}
	original, _ := os.Stat(filepath.Join(source, "shared/public"))
	restored, _ := os.Stat(filepath.Join(destination, "shared/public"))
	if restored.Mode() != original.Mode() {
		t.Errorf("shared/public came back as %v, not %v", restored.Mode(), original.Mode())
	}
}

func TestOwnersAreRecordedByNameAndNotByNumber(t *testing.T) {
	source := t.TempDir()
	writeTree(t, source, map[string]string{"file": "x"})
	var archived bytes.Buffer
	if _, errorValue := WriteFiles(&archived, []FileRoot{{Role: "state", Path: source}}, SQLiteSnapshots{ScratchDirectoryPath: t.TempDir()}); errorValue != nil {
		t.Fatal(errorValue)
	}
	current, _ := user.Current()
	reader := tar.NewReader(&archived)
	for {
		header, errorValue := reader.Next()
		if errorValue == io.EOF {
			break
		}
		if header.Uname != current.Username || header.Gname == "" {
			t.Errorf("%s records owner %q:%q, not the account's name", header.Name, header.Uname, header.Gname)
		}
	}
}

func TestAnOwnerThisComputerLacksIsReportedAndNotGuessedFromItsNumber(t *testing.T) {
	current, _ := user.Current()
	group, _ := user.LookupGroupId(current.Gid)
	var archived bytes.Buffer
	writer := tar.NewWriter(&archived)
	writer.WriteHeader(&tar.Header{Name: "workspace/", Typeflag: tar.TypeDir, Mode: 0o755, Uname: current.Username, Gname: group.Name})
	writer.WriteHeader(&tar.Header{
		Name: "workspace/private.md", Typeflag: tar.TypeReg, Mode: 0o600, Size: 1,
		Uname: "bc_person_nobody_here", Gname: "bc_person_nobody_here", Uid: os.Getuid(), Gid: os.Getgid(),
	})
	writer.Write([]byte("x"))
	writer.Close()
	destination := filepath.Join(t.TempDir(), "workspace")
	extracted, errorValue := ExtractFiles(&archived, []FileRoot{{Role: "workspace", Path: destination}})
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	if len(extracted.Unresolved) != 1 || extracted.Unresolved[0].UserName != "bc_person_nobody_here" {
		t.Fatalf("the unknown owner was not reported: %+v", extracted.Unresolved)
	}
}

func TestAnEntryCannotBeWrittenThroughASymlinkTheArchivePlanted(t *testing.T) {
	outside := t.TempDir()
	var archived bytes.Buffer
	writer := tar.NewWriter(&archived)
	writer.WriteHeader(&tar.Header{Name: "workspace/", Typeflag: tar.TypeDir, Mode: 0o755})
	writer.WriteHeader(&tar.Header{Name: "workspace/door", Typeflag: tar.TypeSymlink, Linkname: outside})
	writer.WriteHeader(&tar.Header{Name: "workspace/door/planted", Typeflag: tar.TypeReg, Mode: 0o600, Size: 1})
	writer.Write([]byte("x"))
	writer.Close()
	_, errorValue := ExtractFiles(&archived, []FileRoot{{Role: "workspace", Path: filepath.Join(t.TempDir(), "workspace")}})
	if errorValue == nil {
		t.Fatal("an entry was written through a symlink")
	}
	if _, statError := os.Stat(filepath.Join(outside, "planted")); statError == nil {
		t.Fatal("the planted file landed outside the root")
	}
}

func TestWhatChangedBetweenAFileAndADirectoryIsReplaced(t *testing.T) {
	before := workspaceHolding(t, map[string]string{"notes/first": "in a directory", "plan": "a file"})
	after := workspaceHolding(t, map[string]string{"notes": "one file now", "plan/second": "in a directory now"})
	destination := resolvedTemporaryDirectory(t)
	roots := []FileRoot{{Role: "workspace", Path: destination}}
	if _, errorValue := ExtractFiles(before, roots); errorValue != nil {
		t.Fatal(errorValue)
	}

	extracted, errorValue := ExtractFiles(after, roots)

	if errorValue != nil {
		t.Fatal(errorValue)
	}
	notes, _ := os.ReadFile(filepath.Join(destination, "notes"))
	plan, _ := os.ReadFile(filepath.Join(destination, "plan", "second"))
	if string(notes) != "one file now" || string(plan) != "in a directory now" {
		t.Fatalf("notes holds %q and plan/second holds %q", notes, plan)
	}
	if !slices.Equal(extracted.Removed, []string{filepath.Join(destination, "notes")}) {
		t.Fatalf("the report names %v removed, so what the directory held would still wait for its owner", extracted.Removed)
	}
}

func TestAFileNamedLikeAWholeRootIsRefused(t *testing.T) {
	var archived bytes.Buffer
	writer := tar.NewWriter(&archived)
	writer.WriteHeader(&tar.Header{Name: "workspace", Typeflag: tar.TypeReg, Mode: 0o600, Size: 1})
	writer.Write([]byte("x"))
	writer.Close()
	destination := t.TempDir()
	if errorValue := os.WriteFile(filepath.Join(destination, "kept"), []byte("kept"), 0o600); errorValue != nil {
		t.Fatal(errorValue)
	}

	_, errorValue := ExtractFiles(&archived, []FileRoot{{Role: "workspace", Path: destination}})

	if _, statError := os.Stat(filepath.Join(destination, "kept")); errorValue == nil || statError != nil {
		t.Fatalf("a file replaced the whole root: refused with %v, and what it held: %v", errorValue, statError)
	}
}

func workspaceHolding(t *testing.T, files map[string]string) *bytes.Buffer {
	t.Helper()
	source := t.TempDir()
	writeTree(t, source, files)
	var archived bytes.Buffer
	if _, errorValue := WriteFiles(&archived, []FileRoot{{Role: "workspace", Path: source}}, SQLiteSnapshots{ScratchDirectoryPath: t.TempDir()}); errorValue != nil {
		t.Fatal(errorValue)
	}
	return &archived
}

func resolvedTemporaryDirectory(t *testing.T) string {
	t.Helper()
	resolved, errorValue := filepath.EvalSymlinks(t.TempDir())
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	return resolved
}

func TestAnEntryThatClimbsOutOfItsRootIsRefused(t *testing.T) {
	var archived bytes.Buffer
	writer := tar.NewWriter(&archived)
	writer.WriteHeader(&tar.Header{Name: "workspace/../../escape", Typeflag: tar.TypeReg, Mode: 0o600, Size: 1})
	writer.Write([]byte("x"))
	writer.Close()
	_, errorValue := ExtractFiles(&archived, []FileRoot{{Role: "workspace", Path: filepath.Join(t.TempDir(), "workspace")}})
	if errorValue == nil || !strings.Contains(errorValue.Error(), "outside") {
		t.Fatalf("an entry outside every root was accepted: %v", errorValue)
	}
}

func TestAnEntryUnderARootTheBackupDoesNotListIsRefused(t *testing.T) {
	var archived bytes.Buffer
	writer := tar.NewWriter(&archived)
	writer.WriteHeader(&tar.Header{Name: "elsewhere/file", Typeflag: tar.TypeReg, Mode: 0o600, Size: 1})
	writer.Write([]byte("x"))
	writer.Close()
	if _, errorValue := ExtractFiles(&archived, []FileRoot{{Role: "workspace", Path: t.TempDir()}}); errorValue == nil {
		t.Fatal("an entry under an unknown root was accepted")
	}
}

func TestALiveSQLiteDatabaseIsTakenWholeWithWhatItsLogHolds(t *testing.T) {
	source := t.TempDir()
	databasePath := filepath.Join(source, "internkim.sqlite")
	database, errorValue := sql.Open("sqlite", "file:"+databasePath+"?_pragma=journal_mode(WAL)")
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	defer database.Close()
	database.SetMaxOpenConns(1)
	for _, statement := range []string{
		"PRAGMA wal_autocheckpoint=0",
		"CREATE TABLE profile (name TEXT)",
		"INSERT INTO profile VALUES ('이샘플')",
	} {
		if _, errorValue := database.Exec(statement); errorValue != nil {
			t.Fatal(errorValue)
		}
	}
	if information, errorValue := os.Stat(databasePath + "-wal"); errorValue != nil || information.Size() == 0 {
		t.Fatalf("the test needs the row to still be in the write-ahead log: %v", errorValue)
	}
	destination := filepath.Join(t.TempDir(), "state")
	archiveAndExtract(t, []FileRoot{{Role: "state", Path: source}}, []FileRoot{{Role: "state", Path: destination}})

	if _, errorValue := os.Stat(filepath.Join(destination, "internkim.sqlite-wal")); errorValue == nil {
		t.Error("the write-ahead log was archived beside a snapshot that already holds it")
	}
	restored, errorValue := sql.Open("sqlite", "file:"+filepath.Join(destination, "internkim.sqlite")+"?mode=ro")
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	defer restored.Close()
	var name string
	if errorValue := restored.QueryRow("SELECT name FROM profile").Scan(&name); errorValue != nil || name != "이샘플" {
		t.Fatalf("the restored database lost the row its log held: %q %v", name, errorValue)
	}
}

type refusedSnapshots struct{}

func (refusedSnapshots) Snapshot(string) (string, error) {
	return "", errors.New("SQLite refused")
}

func TestADatabaseSQLiteWillNotCopyIsTakenWithItsLogHoweverItWasNamed(t *testing.T) {
	source := t.TempDir()
	writeTree(t, source, map[string]string{"memory.db": "SQLite format 3\x00pages", "memory.db-wal": "frames"})
	root := FileRoot{Role: "workspace", Path: source}
	for name, write := range map[string]func(io.Writer) (FilesReport, error){
		"the whole tree": func(output io.Writer) (FilesReport, error) {
			return WriteFiles(output, []FileRoot{root}, refusedSnapshots{})
		},
		"the changed one": func(output io.Writer) (FilesReport, error) {
			return WriteEntries(output, []ChangedEntry{{Root: root, Relative: "memory.db"}}, refusedSnapshots{})
		},
	} {
		var archived bytes.Buffer
		if written, errorValue := write(&archived); errorValue != nil || written.Files != 2 {
			t.Fatalf("%s: wrote %d files (%v), want the database and its log once each", name, written.Files, errorValue)
		}
		destination := t.TempDir()
		extracted, errorValue := ExtractFiles(&archived, []FileRoot{{Role: "workspace", Path: destination}})
		if errorValue != nil || len(extracted.LogsLeftOut) != 0 {
			t.Fatalf("%s: left out %v (%v)", name, extracted.LogsLeftOut, errorValue)
		}
		if held, _ := os.ReadFile(filepath.Join(destination, "memory.db-wal")); string(held) != "frames" {
			t.Errorf("%s: the log came back as %q", name, held)
		}
	}
}

func TestARootThatIsASymlinkIsFollowedOnBothSides(t *testing.T) {
	sourceTarget := t.TempDir()
	writeTree(t, sourceTarget, map[string]string{"shared/public/deck.pdf": "deck"})
	sourceLink := filepath.Join(t.TempDir(), "workspace")
	os.Symlink(sourceTarget, sourceLink)
	destinationTarget := t.TempDir()
	destinationLink := filepath.Join(t.TempDir(), "workspace")
	os.Symlink(destinationTarget, destinationLink)

	archiveAndExtract(t, []FileRoot{{Role: "workspace", Path: sourceLink}}, []FileRoot{{Role: "workspace", Path: destinationLink}})

	if document, _ := os.ReadFile(filepath.Join(destinationTarget, "shared/public/deck.pdf")); string(document) != "deck" {
		t.Errorf("the file did not land behind the destination's symlink: %q", document)
	}
	if information, errorValue := os.Lstat(destinationLink); errorValue != nil || information.Mode()&os.ModeSymlink == 0 {
		t.Error("the destination's symlink was replaced")
	}
}

func TestEverySQLiteDatabaseUnderARootIsTakenWholeHoweverDeepItSits(t *testing.T) {
	source := t.TempDir()
	databasePaths := map[string]string{
		".blueclaw/memory/persons/person-1.db": "이샘플",
		".blueclaw/memory/circles/member.db":   "박예시",
	}
	for relativePath, name := range databasePaths {
		writeLiveDatabase(t, filepath.Join(source, relativePath), name)
	}

	destination := filepath.Join(t.TempDir(), "workspace")
	archiveAndExtract(t, []FileRoot{{Role: "workspace", Path: source}}, []FileRoot{{Role: "workspace", Path: destination}})

	for relativePath, name := range databasePaths {
		restoredPath := filepath.Join(destination, relativePath)
		if _, errorValue := os.Stat(restoredPath + "-wal"); errorValue == nil {
			t.Errorf("%s was archived beside a write-ahead log the snapshot already holds", relativePath)
		}
		restored, errorValue := sql.Open("sqlite", "file:"+restoredPath+"?mode=ro")
		if errorValue != nil {
			t.Fatalf("open %s: %v", relativePath, errorValue)
		}
		var restoredName string
		errorValue = restored.QueryRow("SELECT name FROM profile").Scan(&restoredName)
		restored.Close()
		if errorValue != nil || restoredName != name {
			t.Errorf("%s lost the row its log held: %q %v", relativePath, restoredName, errorValue)
		}
	}
}

func writeLiveDatabase(t *testing.T, databasePath string, name string) {
	t.Helper()
	if errorValue := os.MkdirAll(filepath.Dir(databasePath), 0o700); errorValue != nil {
		t.Fatal(errorValue)
	}
	database, errorValue := sql.Open("sqlite", "file:"+databasePath+"?_pragma=journal_mode(WAL)")
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	defer database.Close()
	database.SetMaxOpenConns(1)
	for _, statement := range []string{
		"PRAGMA wal_autocheckpoint=0",
		"CREATE TABLE profile (name TEXT)",
		"INSERT INTO profile VALUES ('" + name + "')",
	} {
		if _, errorValue := database.Exec(statement); errorValue != nil {
			t.Fatal(errorValue)
		}
	}
	if information, errorValue := os.Stat(databasePath + "-wal"); errorValue != nil || information.Size() == 0 {
		t.Fatalf("the test needs the row to still be in the write-ahead log: %v", errorValue)
	}
}

func TestAnEntryItsRootKeepsForThisBoxIsNotRestored(t *testing.T) {
	var archived bytes.Buffer
	writer := tar.NewWriter(&archived)
	writer.WriteHeader(&tar.Header{Name: "state/current", Typeflag: tar.TypeSymlink, Linkname: "companies/another"})
	writer.WriteHeader(&tar.Header{Name: "state/box/identity.json", Typeflag: tar.TypeReg, Mode: 0o600, Size: 1})
	writer.Write([]byte("y"))
	writer.WriteHeader(&tar.Header{Name: "state/companies/held/roster.json", Typeflag: tar.TypeReg, Mode: 0o600, Size: 1})
	writer.Write([]byte("x"))
	writer.Close()
	destination := t.TempDir()
	if errorValue := os.MkdirAll(filepath.Join(destination, "box"), 0o700); errorValue != nil {
		t.Fatal(errorValue)
	}
	if errorValue := os.WriteFile(filepath.Join(destination, "box", "identity.json"), []byte("this box"), 0o600); errorValue != nil {
		t.Fatal(errorValue)
	}

	extracted, errorValue := ExtractFiles(&archived, []FileRoot{{Role: "state", Path: destination, KeptByThisBox: []string{"current", "box"}}})

	if errorValue != nil {
		t.Fatal(errorValue)
	}
	if _, errorValue := os.Lstat(filepath.Join(destination, "current")); !os.IsNotExist(errorValue) {
		t.Error("an entry the root keeps for this box was restored over it")
	}
	if held, _ := os.ReadFile(filepath.Join(destination, "box", "identity.json")); string(held) != "this box" {
		t.Errorf("an entry inside what the root keeps for this box wrote over it: %q", held)
	}
	if extracted.Files != 1 {
		t.Errorf("restored %d files, want the one roster", extracted.Files)
	}
}
