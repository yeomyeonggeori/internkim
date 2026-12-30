package filestream

import (
	"context"
	"database/sql"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/hostbackup"
	"github.com/yeomyeonggeori/internkim/internal/offsite"
)

func TestADatabaseWrittenAfterTheFullEntryIsReplayedWhole(t *testing.T) {
	kept := &keptObjects{objects: map[string][]byte{}}
	follower := aFollower(t, kept)
	root := follower.Roots[0]
	database := aLiveDatabase(t, filepath.Join(root.Path, "memory.db"))
	rememberFacts(t, database, 0, 400)
	forgetFacts(t, database, "id % 3 = 0")
	state := startedWithItsFullEntryKept(t, follower)

	rememberFacts(t, database, 400, 460)
	keepAsSeen(t, state, "memory.db-shm", "memory.db-wal")

	if facts := factsReplayed(t, follower, "memory.db"); facts != factsIn(t, database) {
		t.Fatalf("the replayed database holds %d facts, want %d", facts, factsIn(t, database))
	}
}

func TestADatabaseCheckpointedBetweenEntriesIsReplayedWhole(t *testing.T) {
	kept := &keptObjects{objects: map[string][]byte{}}
	follower := aFollower(t, kept)
	database := aLiveDatabase(t, filepath.Join(follower.Roots[0].Path, "memory.db"))
	rememberFacts(t, database, 0, 200)
	state := startedWithItsFullEntryKept(t, follower)

	rememberFacts(t, database, 200, 260)
	keepAsSeen(t, state, "memory.db-wal")
	forgetFacts(t, database, "id % 2 = 0")
	keepAsSeen(t, state, "memory.db", "memory.db-wal")
	rememberFacts(t, database, 260, 280)
	keepAsSeen(t, state, "memory.db-wal")

	if facts := factsReplayed(t, follower, "memory.db"); facts != factsIn(t, database) {
		t.Fatalf("the replayed database holds %d facts, want %d", facts, factsIn(t, database))
	}
}

func TestReadingADatabaseToKeepItKeepsNoFurtherEntry(t *testing.T) {
	kept := &keptObjects{objects: map[string][]byte{}}
	follower := aFollower(t, kept)
	database := aLiveDatabase(t, filepath.Join(follower.Roots[0].Path, "memory.db"))
	state := startedWithItsFullEntryKept(t, follower)

	rememberFacts(t, database, 0, 10)
	keepAsSeen(t, state, "memory.db-wal")
	afterTheWrite := kept.journalEntries()
	keepAsSeen(t, state, "memory.db", "memory.db-shm", "memory.db-wal")

	if entries := kept.journalEntries(); entries != afterTheWrite {
		t.Fatalf("the journal went from %d to %d entries when the follower's own read closed the database", afterTheWrite, entries)
	}
}

func TestAFileOnlyNamedLikeADatabasesLogIsKeptAsItself(t *testing.T) {
	kept := &keptObjects{objects: map[string][]byte{}}
	follower := aFollower(t, kept)
	state := startedWithItsFullEntryKept(t, follower)
	for name, contents := range map[string]string{"travel": "a folder of notes", "travel-journal": "written on the way"} {
		if errorValue := os.WriteFile(filepath.Join(follower.Roots[0].Path, name), []byte(contents), 0o600); errorValue != nil {
			t.Fatal(errorValue)
		}
	}

	keepAsSeen(t, state, "travel", "travel-journal")

	replayed := replayedEntries(t, follower)
	if last := replayed[len(replayed)-1]; !strings.Contains(last.contents, "written on the way") {
		t.Fatal("a person's file ending in -journal was taken for a database's log and not kept")
	}
}

func aLiveDatabase(t *testing.T, databasePath string) *sql.DB {
	t.Helper()
	database, errorValue := sql.Open("sqlite", "file:"+databasePath+"?_pragma=journal_mode(WAL)")
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	database.SetMaxOpenConns(1)
	t.Cleanup(func() { database.Close() })
	run(t, database, "PRAGMA wal_autocheckpoint=0")
	run(t, database, "CREATE TABLE fact (id INTEGER PRIMARY KEY, content TEXT)")
	run(t, database, "CREATE INDEX fact_content ON fact (content)")
	run(t, database, "PRAGMA wal_checkpoint(TRUNCATE)")
	return database
}

func run(t *testing.T, database *sql.DB, statement string, arguments ...any) {
	t.Helper()
	if _, errorValue := database.Exec(statement, arguments...); errorValue != nil {
		t.Fatalf("%s: %v", statement, errorValue)
	}
}

func rememberFacts(t *testing.T, database *sql.DB, from, to int) {
	t.Helper()
	for number := from; number < to; number++ {
		run(t, database, "INSERT INTO fact VALUES (?, ?)", number, fmt.Sprintf("%d %s", number*7919%1000, strings.Repeat("fact ", 40)))
	}
}

func forgetFacts(t *testing.T, database *sql.DB, condition string) {
	t.Helper()
	run(t, database, "DELETE FROM fact WHERE "+condition)
	run(t, database, "PRAGMA wal_checkpoint(TRUNCATE)")
}

func keepAsSeen(t *testing.T, state *following, names ...string) {
	t.Helper()
	gathered := newGathering()
	for _, name := range names {
		state.gather(&gathered, []Change{{Root: state.Roots[0], Relative: name}})
	}
	if errorValue := state.keepWhatChanged(context.Background(), gathered); errorValue != nil {
		t.Fatal(errorValue)
	}
}

func factsReplayed(t *testing.T, follower Follower, name string) int {
	t.Helper()
	replayedPath := t.TempDir()
	roots := []hostbackup.FileRoot{{Role: follower.Roots[0].Role, Path: replayedPath}}
	cache := offsite.ChunkCache{DirectoryPath: filepath.Join(t.TempDir(), "file-chunks")}
	if _, errorValue := follower.Journal.Replay(context.Background(), follower.Keyring, cache, func(entry Entry, contents io.Reader) error {
		for _, removed := range entry.Removed {
			os.Remove(filepath.Join(replayedPath, strings.TrimPrefix(removed, roots[0].Role+"/")))
		}
		_, errorValue := hostbackup.ExtractFiles(contents, roots)
		return errorValue
	}); errorValue != nil {
		t.Fatal(errorValue)
	}
	database, errorValue := sql.Open("sqlite", "file:"+filepath.Join(replayedPath, name))
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	defer database.Close()
	var verdict string
	if errorValue := database.QueryRow("PRAGMA integrity_check(1)").Scan(&verdict); errorValue != nil || verdict != "ok" {
		t.Fatalf("the replayed database is damaged: %s %v", verdict, errorValue)
	}
	return factsIn(t, database)
}

func factsIn(t *testing.T, database *sql.DB) int {
	t.Helper()
	var count int
	if errorValue := database.QueryRow("SELECT count(*) FROM fact").Scan(&count); errorValue != nil {
		t.Fatal(errorValue)
	}
	return count
}
