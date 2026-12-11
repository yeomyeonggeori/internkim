//go:build linux || darwin

package filestream

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"testing"
	"time"

	_ "modernc.org/sqlite"

	"github.com/yeomyeonggeori/internkim/internal/hostbackup"
	"github.com/yeomyeonggeori/internkim/internal/offsite"
)

func TestADatabaseAtRestStopsBeingKeptAfterItIsRead(t *testing.T) {
	kept := &keptObjects{objects: map[string][]byte{}}
	follower := aFollower(t, kept)
	writeADatabase(t, filepath.Join(follower.Roots[0].Path, "tasks.db"))
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	ended := make(chan error, 1)
	go func() { ended <- follower.Run(ctx) }()

	waitForTheFullEntry(t, follower)
	time.Sleep(longestWait)
	settled := kept.journalEntries()
	time.Sleep(longestWait)
	later := kept.journalEntries()

	if settled == 0 {
		t.Fatal("the follower kept nothing, so the test watched nothing")
	}
	if later != settled {
		t.Fatalf("the journal grew from %d to %d entries while nothing changed: keeping the database is seen as a change to it", settled, later)
	}
	cancel()
	<-ended
}

func writeADatabase(t *testing.T, databasePath string) {
	t.Helper()
	database, errorValue := sql.Open("sqlite", "file:"+databasePath+"?_pragma=journal_mode(WAL)")
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	defer database.Close()
	if _, errorValue := database.Exec("create table task (id integer primary key, title text); insert into task (title) values ('first')"); errorValue != nil {
		t.Fatal(errorValue)
	}
}

func TestAWriterIsAnsweredOnlyOnceWhatItWroteIsKeptAndTheJournalReplaysIt(t *testing.T) {
	kept := &keptObjects{objects: map[string][]byte{}}
	follower := aFollower(t, kept)
	root := follower.Roots[0]
	follower.Barrier = NewBarrier(root.Path, root.Role)
	if errorValue := follower.Barrier.Prepare(); errorValue != nil {
		t.Fatal(errorValue)
	}
	writeTestFile(t, filepath.Join(root.Path, "roster.json"), "first roster")
	ctx, cancel := context.WithCancel(context.Background())
	ended := make(chan error, 1)
	go func() { ended <- follower.Run(ctx) }()
	t.Cleanup(func() {
		cancel()
		<-ended
	})
	waitForTheFullEntry(t, follower)

	writeTestFile(t, filepath.Join(root.Path, "roster.json"), "second roster")
	writeTestFile(t, filepath.Join(root.Path, "minutes", "2026-11-30.md"), "회의록")
	asking, stopAsking := context.WithTimeout(ctx, 10*time.Second)
	defer stopAsking()
	if errorValue := follower.Barrier.Wait(asking); errorValue != nil {
		t.Fatalf("the writer was never answered: %v", errorValue)
	}

	restored := replayedInto(t, follower)
	for relative, wanted := range map[string]string{"roster.json": "second roster", "minutes/2026-11-30.md": "회의록"} {
		contents, errorValue := os.ReadFile(filepath.Join(restored, filepath.FromSlash(relative)))
		if errorValue != nil || string(contents) != wanted {
			t.Errorf("the journal replays %s as %q (%v), and the writer had been told %q was kept", relative, contents, errorValue, wanted)
		}
	}
}

func TestADatabaseHeldOpenWhileItIsWrittenReplaysIntactWithEveryRow(t *testing.T) {
	const rows = 300
	kept := &keptObjects{objects: map[string][]byte{}}
	follower := aFollower(t, kept)
	root := follower.Roots[0]
	follower.Barrier = NewBarrier(root.Path, root.Role)
	if errorValue := follower.Barrier.Prepare(); errorValue != nil {
		t.Fatal(errorValue)
	}
	database := aDatabaseHeldOpen(t, filepath.Join(root.Path, "memory.db"))
	ctx, cancel := context.WithCancel(context.Background())
	ended := make(chan error, 1)
	go func() { ended <- follower.Run(ctx) }()
	t.Cleanup(func() {
		cancel()
		<-ended
	})
	waitForTheFullEntry(t, follower)

	for row := range rows {
		if _, errorValue := database.Exec("insert into memory (body) values (?)", fmt.Sprintf("기억 %d", row)); errorValue != nil {
			t.Fatal(errorValue)
		}
		if row%50 == 0 {
			time.Sleep(quietWait)
		}
	}
	asking, stopAsking := context.WithTimeout(ctx, 10*time.Second)
	defer stopAsking()
	if errorValue := follower.Barrier.Wait(asking); errorValue != nil {
		t.Fatalf("the writer was never answered: %v", errorValue)
	}

	replayed := openedReadOnly(t, filepath.Join(replayedInto(t, follower), "memory.db"))
	var integrity string
	if errorValue := replayed.QueryRow("pragma integrity_check").Scan(&integrity); errorValue != nil || integrity != "ok" {
		t.Fatalf("the replayed database answers integrity_check with %q (%v)", integrity, errorValue)
	}
	var count int
	if errorValue := replayed.QueryRow("select count(*) from memory").Scan(&count); errorValue != nil || count != rows {
		t.Fatalf("the replayed database holds %d rows (%v), and the writer was told all %d were kept", count, errorValue, rows)
	}
}

func aDatabaseHeldOpen(t *testing.T, databasePath string) *sql.DB {
	t.Helper()
	database, errorValue := sql.Open("sqlite", "file:"+databasePath+"?_pragma=journal_mode(WAL)")
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	database.SetMaxOpenConns(1)
	t.Cleanup(func() { database.Close() })
	if _, errorValue := database.Exec("create table memory (id integer primary key, body text not null)"); errorValue != nil {
		t.Fatal(errorValue)
	}
	return database
}

func openedReadOnly(t *testing.T, databasePath string) *sql.DB {
	t.Helper()
	database, errorValue := sql.Open("sqlite", "file:"+databasePath)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	t.Cleanup(func() { database.Close() })
	return database
}

func writeTestFile(t *testing.T, filePath string, contents string) {
	t.Helper()
	if errorValue := os.MkdirAll(filepath.Dir(filePath), 0o700); errorValue != nil {
		t.Fatal(errorValue)
	}
	if errorValue := os.WriteFile(filePath, []byte(contents), 0o600); errorValue != nil {
		t.Fatal(errorValue)
	}
}

func waitForTheFullEntry(t *testing.T, follower Follower) {
	t.Helper()
	cache := offsite.ChunkCache{DirectoryPath: filepath.Join(t.TempDir(), "file-chunks")}
	for range 200 {
		_, errorValue := follower.Journal.Replay(context.Background(), follower.Keyring, cache, func(Entry, io.Reader) error { return nil })
		if errorValue == nil {
			return
		}
		if !errors.Is(errorValue, ErrNoFullEntry) {
			t.Fatal(errorValue)
		}
		time.Sleep(50 * time.Millisecond)
	}
	t.Fatal("the follower never kept the whole tree")
}

func replayedInto(t *testing.T, follower Follower) string {
	t.Helper()
	restored := t.TempDir()
	roots := []hostbackup.FileRoot{{Role: follower.Roots[0].Role, Path: restored}}
	cache := offsite.ChunkCache{DirectoryPath: filepath.Join(t.TempDir(), "file-chunks")}
	_, errorValue := follower.Journal.Replay(context.Background(), follower.Keyring, cache, func(entry Entry, contents io.Reader) error {
		_, errorValue := hostbackup.ExtractFiles(contents, roots)
		return errorValue
	})
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	return restored
}

func TestARootMadeAfterTheFollowerStartedIsKeptBeforeItsWriterIsAnswered(t *testing.T) {
	kept := &keptObjects{objects: map[string][]byte{}}
	follower := aFollower(t, kept)
	barrierRoot := follower.Roots[0]
	lateRoot := hostbackup.FileRoot{Role: "administration", Path: filepath.Join(t.TempDir(), "administration")}
	follower.Roots = append(follower.Roots, lateRoot)
	follower.Barrier = NewBarrier(barrierRoot.Path, barrierRoot.Role)
	if errorValue := follower.Barrier.Prepare(); errorValue != nil {
		t.Fatal(errorValue)
	}
	ctx, cancel := context.WithCancel(context.Background())
	ended := make(chan error, 1)
	go func() { ended <- follower.Run(ctx) }()
	t.Cleanup(func() {
		cancel()
		<-ended
	})
	waitForTheFullEntry(t, follower)

	writeTestFile(t, filepath.Join(lateRoot.Path, "state", "admin", "buzz-invites.json"), "invites")
	asking, stopAsking := context.WithTimeout(ctx, 10*time.Second)
	defer stopAsking()
	if errorValue := follower.Barrier.Wait(asking); errorValue != nil {
		t.Fatalf("the writer was never answered: %v", errorValue)
	}

	restored := t.TempDir()
	roots := []hostbackup.FileRoot{{Role: barrierRoot.Role, Path: filepath.Join(restored, barrierRoot.Role)}, {Role: lateRoot.Role, Path: filepath.Join(restored, lateRoot.Role)}}
	cache := offsite.ChunkCache{DirectoryPath: filepath.Join(t.TempDir(), "file-chunks")}
	if _, errorValue := follower.Journal.Replay(context.Background(), follower.Keyring, cache, func(entry Entry, contents io.Reader) error {
		_, errorValue := hostbackup.ExtractFiles(contents, roots)
		return errorValue
	}); errorValue != nil {
		t.Fatal(errorValue)
	}
	contents, errorValue := os.ReadFile(filepath.Join(restored, lateRoot.Role, "state", "admin", "buzz-invites.json"))
	if errorValue != nil || string(contents) != "invites" {
		t.Errorf("the journal replays a file under a root made after the follower started as %q (%v), and its writer had been told it was kept", contents, errorValue)
	}
}
