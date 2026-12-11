package walstream

import (
	"bytes"
	"context"
	"errors"
	"path/filepath"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgconn"

	"github.com/yeomyeonggeori/internkim/internal/box"
	"github.com/yeomyeonggeori/internkim/internal/offsite"
)

func TestALiveCopyFollowsTheKeptWALAndIsTakenOverWithoutARebuild(t *testing.T) {
	database := theCarriedPostgreSQL(t)
	destination, keyring := aCompanyStore(t)
	running := database.start(t)
	running.execute(t, "CREATE TABLE minutes (id serial PRIMARY KEY, body text NOT NULL)", "INSERT INTO minutes (body) VALUES ('첫 회의, in the base backup')")
	following, stopFollowing := context.WithCancel(context.Background())
	followed := make(chan error, 1)
	go func() { followed <- database.follower(destination, keyring).Run(following) }()
	waitForABaseBackup(t, destination)

	standby := database.elsewhere(t)
	live := LiveDatabase{DataPath: standby.dataPath + "-live", CarriedMajor: 17}
	cache := offsite.ChunkCache{DirectoryPath: filepath.Join(t.TempDir(), "base-chunks")}
	buildOnceTheBackupsEndIsKept(t, live, destination, keyring, cache)
	copyRunning := standby.startTheLiveCopy(t, live.DataPath)
	running.execute(t, "INSERT INTO minutes (body) VALUES ('두 번째 회의, while the copy follows')")
	copyRunning.waitUntilItAnswers(t, "SELECT count(*) FROM minutes", "2", func() {
		if _, errorValue := live.KeepUp(context.Background(), destination, keyring); errorValue != nil {
			t.Fatal(errorValue)
		}
	})

	running.execute(t, "INSERT INTO minutes (body) VALUES ('세 번째 회의, after the copy last caught up')")
	stopFollowing()
	if errorValue := <-followed; !errors.Is(errorValue, context.Canceled) {
		t.Fatalf("the follower stopped with %v", errorValue)
	}
	running.stop(t)
	copyRunning.stop(t)

	if _, errorValue := live.Adopt(context.Background(), destination, keyring, standby.dataPath); errorValue != nil {
		t.Fatal(errorValue)
	}
	standby.runTheDataService(t, "postgres-recover")
	promoted := standby.start(t)
	if required := promoted.query(t, "SHOW synchronous_standby_names"); required != StandbyName {
		t.Errorf("the adopted copy commits without waiting for %q (it waits for %q), so it could acknowledge a commit before its WAL follower keeps it", StandbyName, required)
	}
	promoted.execute(t, "SET synchronous_commit TO local", "INSERT INTO minutes (body) VALUES ('네 번째 회의, on the box that took over')")
	answered := promoted.query(t, "SELECT body FROM minutes ORDER BY id")
	wanted := "첫 회의, in the base backup\n두 번째 회의, while the copy follows\n세 번째 회의, after the copy last caught up\n네 번째 회의, on the box that took over"
	if answered != wanted {
		t.Fatalf("the adopted copy holds %q, want %q", answered, wanted)
	}
	if _, errorValue := live.KeepUp(context.Background(), destination, keyring); !errors.Is(errorValue, ErrNoLiveDatabase) {
		t.Fatalf("after the take-over the box still keeps a live copy: %v", errorValue)
	}
}

func buildOnceTheBackupsEndIsKept(t *testing.T, live LiveDatabase, destination offsite.Destination, keyring box.Keyring, cache offsite.ChunkCache) {
	t.Helper()
	var errorValue error
	for range 100 {
		if _, errorValue = live.Build(context.Background(), destination, keyring, cache); errorValue == nil {
			return
		}
		time.Sleep(100 * time.Millisecond)
	}
	t.Fatal(errorValue)
}

func (database carriedDatabase) startTheLiveCopy(t *testing.T, liveDataPath string) runningDatabase {
	t.Helper()
	copied := database
	copied.layout.DatabaseSocketDirectory = liveDataPath
	running := runningDatabase{carriedDatabase: copied, server: database.dataService("postgres-live"), log: &bytes.Buffer{}, ended: make(chan error, 1)}
	running.server.Stdout, running.server.Stderr = running.log, running.log
	if errorValue := running.server.Start(); errorValue != nil {
		t.Fatal(errorValue)
	}
	go func() { running.ended <- running.server.Wait() }()
	t.Cleanup(func() { running.stop(t) })
	return running
}

func (running runningDatabase) waitUntilItAnswers(t *testing.T, statement string, wanted string, between func()) {
	t.Helper()
	deadline := time.Now().Add(30 * time.Second)
	last := ""
	for time.Now().Before(deadline) {
		between()
		if answered, isAnswered := running.tryQuery(statement); isAnswered {
			if answered == wanted {
				return
			}
			last = answered
		}
		time.Sleep(200 * time.Millisecond)
	}
	t.Fatalf("%s answered %q, never %q:\n%s", statement, last, wanted, running.log)
}

func (running runningDatabase) tryQuery(statement string) (string, bool) {
	connection, errorValue := pgconn.Connect(context.Background(), DatabaseConnection(running.layout))
	if errorValue != nil {
		return "", false
	}
	defer connection.Close(context.Background())
	results, errorValue := connection.Exec(context.Background(), statement).ReadAll()
	if errorValue != nil || len(results[0].Rows) == 0 {
		return "", false
	}
	return string(results[0].Rows[0][0]), true
}
