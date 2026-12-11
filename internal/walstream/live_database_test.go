package walstream_test

import (
	"context"
	"errors"
	"path/filepath"
	"testing"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/offsite"
	"github.com/yeomyeonggeori/internkim/internal/walstream"
	"github.com/yeomyeonggeori/internkim/internal/walstream/carriedpostgresql"
)

func TestALiveCopyFollowsTheKeptWALAndIsTakenOverWithoutARebuild(t *testing.T) {
	database := carriedpostgresql.Find(t)
	company := carriedpostgresql.ACompanyStore(t)
	running := database.Start(t)
	running.Execute(t, "CREATE TABLE minutes (id serial PRIMARY KEY, body text NOT NULL)", "INSERT INTO minutes (body) VALUES ('첫 회의, in the base backup')")
	following, stopFollowing := context.WithCancel(context.Background())
	followed := make(chan error, 1)
	go func() { followed <- database.Follower(company).Run(following) }()
	carriedpostgresql.WaitForABaseBackup(t, company.Destination)

	standby := database.Elsewhere(t)
	live := walstream.LiveDatabase{DataPath: standby.DataPath + "-live", CarriedMajor: 17}
	cache := offsite.ChunkCache{DirectoryPath: filepath.Join(t.TempDir(), "base-chunks")}
	buildOnceTheBackupsEndIsKept(t, live, company, cache)
	copyRunning := standby.StartTheLiveCopy(t, live.DataPath)
	running.Execute(t, "INSERT INTO minutes (body) VALUES ('두 번째 회의, while the copy follows')")
	waitUntilItAnswers(t, copyRunning, "SELECT count(*) FROM minutes", "2", func() {
		if _, errorValue := live.KeepUp(context.Background(), company.Destination, company.Keyring); errorValue != nil {
			t.Fatal(errorValue)
		}
	})

	running.Execute(t, "INSERT INTO minutes (body) VALUES ('세 번째 회의, after the copy last caught up')")
	stopFollowing()
	if errorValue := <-followed; !errors.Is(errorValue, context.Canceled) {
		t.Fatalf("the follower stopped with %v", errorValue)
	}
	running.Stop(t)
	copyRunning.Stop(t)

	if _, errorValue := live.Adopt(context.Background(), company.Destination, company.Keyring, standby.DataPath); errorValue != nil {
		t.Fatal(errorValue)
	}
	standby.RunTheDataService(t, "postgres-recover")
	promoted := standby.Start(t)
	if required := promoted.Query(t, "SHOW synchronous_standby_names"); required != walstream.StandbyName {
		t.Errorf("the adopted copy commits without waiting for %q (it waits for %q), so it could acknowledge a commit before its WAL follower keeps it", walstream.StandbyName, required)
	}
	promoted.Execute(t, "SET synchronous_commit TO local", "INSERT INTO minutes (body) VALUES ('네 번째 회의, on the box that took over')")
	answered := promoted.Query(t, "SELECT body FROM minutes ORDER BY id")
	wanted := "첫 회의, in the base backup\n두 번째 회의, while the copy follows\n세 번째 회의, after the copy last caught up\n네 번째 회의, on the box that took over"
	if answered != wanted {
		t.Fatalf("the adopted copy holds %q, want %q", answered, wanted)
	}
	if _, errorValue := live.KeepUp(context.Background(), company.Destination, company.Keyring); !errors.Is(errorValue, walstream.ErrNoLiveDatabase) {
		t.Fatalf("after the take-over the box still keeps a live copy: %v", errorValue)
	}
}

func buildOnceTheBackupsEndIsKept(t *testing.T, live walstream.LiveDatabase, company carriedpostgresql.Company, cache offsite.ChunkCache) {
	t.Helper()
	var errorValue error
	for range 100 {
		if _, errorValue = live.Build(context.Background(), company.Destination, company.Keyring, cache); errorValue == nil {
			return
		}
		time.Sleep(100 * time.Millisecond)
	}
	t.Fatal(errorValue)
}

func waitUntilItAnswers(t *testing.T, running carriedpostgresql.Running, statement string, wanted string, between func()) {
	t.Helper()
	deadline := time.Now().Add(30 * time.Second)
	last := ""
	for time.Now().Before(deadline) {
		between()
		if answered, isAnswered := running.TryQuery(statement); isAnswered {
			if answered == wanted {
				return
			}
			last = answered
		}
		time.Sleep(200 * time.Millisecond)
	}
	t.Fatalf("%s answered %q, never %q:\n%s", statement, last, wanted, running.Log)
}
