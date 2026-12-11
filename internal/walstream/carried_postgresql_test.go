package walstream_test

import (
	"context"
	"errors"
	"path/filepath"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/box"
	"github.com/yeomyeonggeori/internkim/internal/offsite"
	"github.com/yeomyeonggeori/internkim/internal/walstream"
	"github.com/yeomyeonggeori/internkim/internal/walstream/carriedpostgresql"
)

func TestWhatTheFollowerKeptOfTheCarriedPostgreSQLIsRebuiltOnThisMachine(t *testing.T) {
	database := carriedpostgresql.Find(t)
	company := carriedpostgresql.ACompanyStore(t)
	running := database.Start(t)
	running.Execute(t, "CREATE TABLE minutes (id serial PRIMARY KEY, body text NOT NULL)", "INSERT INTO minutes (body) VALUES ('첫 회의, before the base backup')")

	following, stopFollowing := context.WithCancel(context.Background())
	followed := make(chan error, 1)
	go func() { followed <- database.Follower(company).Run(following) }()
	carriedpostgresql.WaitForABaseBackup(t, company.Destination)
	running.Execute(t, "INSERT INTO minutes (body) VALUES ('두 번째 회의, only in the kept WAL')")
	stopFollowing()
	if errorValue := <-followed; !errors.Is(errorValue, context.Canceled) {
		t.Fatalf("the follower stopped with %v", errorValue)
	}
	running.Stop(t)

	rebuilt := database.Elsewhere(t)
	cache := offsite.ChunkCache{DirectoryPath: filepath.Join(t.TempDir(), "base-chunks")}
	if _, errorValue := walstream.RebuildDataDirectory(context.Background(), company.Destination, company.Keyring, cache, rebuilt.DataPath); errorValue != nil {
		t.Fatal(errorValue)
	}
	rebuilt.RunTheDataService(t, "postgres-recover")
	restarted := rebuilt.Start(t)
	answered := restarted.Query(t, "SELECT body FROM minutes ORDER BY id")
	if required := restarted.Query(t, "SHOW synchronous_standby_names"); required != walstream.StandbyName {
		t.Errorf("the rebuilt database commits without waiting for %q (it waits for %q), so it could acknowledge a commit before its WAL follower keeps it", walstream.StandbyName, required)
	}

	wanted := "첫 회의, before the base backup\n두 번째 회의, only in the kept WAL"
	if answered != wanted {
		t.Fatalf("the rebuilt database holds %q, want %q", answered, wanted)
	}
}

func TestAFollowerOfTheCarriedPostgreSQLKeepsUpWhileItFollowsAndNotOnceItStops(t *testing.T) {
	database := carriedpostgresql.Find(t)
	company := carriedpostgresql.ACompanyStore(t)
	running := database.Start(t)
	running.Execute(t, "CREATE TABLE minutes (id serial PRIMARY KEY, body text NOT NULL)")
	follower := database.Follower(company)
	follower.Progress = &box.LogProgress{}

	following, stopFollowing := context.WithCancel(context.Background())
	followed := make(chan error, 1)
	go func() { followed <- follower.Run(following) }()
	carriedpostgresql.WaitForABaseBackup(t, company.Destination)
	running.Execute(t, "INSERT INTO minutes (body) VALUES ('세 번째 회의, kept before the heartbeat')")
	if errorValue := follower.Progress.KeepsUp(); errorValue != nil {
		t.Fatalf("a follower streaming the carried PostgreSQL does not keep up: %v", errorValue)
	}
	stopFollowing()
	<-followed

	if errorValue := follower.Progress.KeepsUp(); !errors.Is(errorValue, box.ErrLogNotFollowed) {
		t.Fatalf("a follower that stopped keeps up by %v, so a heartbeat could vouch for WAL nobody keeps", errorValue)
	}
}
