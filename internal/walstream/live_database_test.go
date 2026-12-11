package walstream_test

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/offsite"
	"github.com/yeomyeonggeori/internkim/internal/walstream"
	"github.com/yeomyeonggeori/internkim/internal/walstream/carriedpostgresql"
)

func TestALiveCopyFollowsTheKeptWALAndIsPromotedWithEveryCommitTheHolderKept(t *testing.T) {
	database := carriedpostgresql.Find(t)
	company := carriedpostgresql.ACompanyStore(t)
	running := database.Start(t)
	running.Execute(t, "CREATE TABLE minutes (id serial PRIMARY KEY, body text NOT NULL)", "INSERT INTO minutes (body) VALUES ('첫 회의, in the base backup')")
	following, stopFollowing := context.WithCancel(context.Background())
	followed := make(chan error, 1)
	go func() { followed <- database.Follower(company).Run(following) }()
	carriedpostgresql.WaitForABaseBackup(t, company.Destination)
	running.Execute(t, "INSERT INTO minutes (body) VALUES ('두 번째 회의, only in the kept WAL when the copy is built')")

	taking := database.Elsewhere(t)
	live := walstream.LiveDatabase{DataPath: taking.DataPath + "-live", CarriedMajor: 17}
	cache := offsite.ChunkCache{DirectoryPath: filepath.Join(t.TempDir(), "base-chunks")}
	buildOnceWhatItNeedsIsKept(t, live, company, cache)
	copyRunning := taking.StartTheLiveCopy(t, live.DataPath)
	running.Execute(t, "INSERT INTO minutes (body) VALUES ('세 번째 회의, while the copy follows')")
	waitUntilItAnswers(t, copyRunning, "SELECT count(*) FROM minutes", "3", func() {
		if _, errorValue := live.KeepUp(context.Background(), company.Destination, company.Keyring); errorValue != nil {
			t.Fatal(errorValue)
		}
	})

	running.Execute(t, "INSERT INTO minutes (body) VALUES ('네 번째 회의, after the copy last caught up')")
	stopFollowing()
	if errorValue := <-followed; !errors.Is(errorValue, context.Canceled) {
		t.Fatalf("the follower stopped with %v", errorValue)
	}
	running.Stop(t)

	promotionStarted := time.Now()
	if _, errorValue := live.KeepUp(context.Background(), company.Destination, company.Keyring); errorValue != nil {
		t.Fatal(errorValue)
	}
	taking.RunTheDataService(t, "postgres-promote")
	t.Logf("the live copy caught up with the last kept WAL and was promoted in %s", time.Since(promotionStarted))
	copyRunning.Stop(t)
	if errorValue := live.MoveTo(taking.DataPath); errorValue != nil {
		t.Fatal(errorValue)
	}

	promoted := taking.Start(t)
	if required := promoted.Query(t, "SHOW synchronous_standby_names"); required != walstream.StandbyName {
		t.Errorf("the promoted copy commits without waiting for %q (it waits for %q), so it could acknowledge a commit before its WAL follower keeps it", walstream.StandbyName, required)
	}
	if timeline := promoted.Query(t, "SELECT timeline_id FROM pg_control_checkpoint()"); timeline != "2" {
		t.Errorf("the promoted copy writes on timeline %s, want 2, the one after the holder's", timeline)
	}
	promoted.Execute(t, "SET synchronous_commit TO local", "INSERT INTO minutes (body) VALUES ('다섯 번째 회의, on the box that took over')")
	answered := promoted.Query(t, "SELECT body FROM minutes ORDER BY id")
	wanted := "첫 회의, in the base backup\n두 번째 회의, only in the kept WAL when the copy is built\n세 번째 회의, while the copy follows\n네 번째 회의, after the copy last caught up\n다섯 번째 회의, on the box that took over"
	if answered != wanted {
		t.Fatalf("the promoted copy holds %q, want %q", answered, wanted)
	}
	if _, errorValue := live.KeepUp(context.Background(), company.Destination, company.Keyring); !errors.Is(errorValue, walstream.ErrNoLiveDatabase) {
		t.Fatalf("after the take-over the box still keeps a live copy: %v", errorValue)
	}
}

func TestOnlyAPromotedLiveCopyIsMovedIntoTheCompanysPlace(t *testing.T) {
	database := carriedpostgresql.Find(t)
	company := carriedpostgresql.ACompanyStore(t)
	running := database.Start(t)
	running.Execute(t, "CREATE TABLE minutes (id serial PRIMARY KEY, body text NOT NULL)")
	following, stopFollowing := context.WithCancel(context.Background())
	followed := make(chan error, 1)
	go func() { followed <- database.Follower(company).Run(following) }()
	carriedpostgresql.WaitForABaseBackup(t, company.Destination)
	taking := database.Elsewhere(t)
	live := walstream.LiveDatabase{DataPath: taking.DataPath + "-live", CarriedMajor: 17}
	cache := offsite.ChunkCache{DirectoryPath: filepath.Join(t.TempDir(), "base-chunks")}
	buildOnceWhatItNeedsIsKept(t, live, company, cache)
	stopFollowing()
	<-followed

	if errorValue := live.MoveTo(taking.DataPath); errorValue == nil {
		t.Fatal("a live copy that still stands by was moved into the company's place, where it would start without taking writes")
	}
	if _, errorValue := live.KeepUp(context.Background(), company.Destination, company.Keyring); errorValue != nil {
		t.Fatalf("refusing to move the live copy left it unable to keep up: %v", errorValue)
	}
}

func TestACopyBuiltByAnEarlierReleaseStillWaitsForItsFollowerOncePromoted(t *testing.T) {
	database := carriedpostgresql.Find(t)
	company := carriedpostgresql.ACompanyStore(t)
	running := database.Start(t)
	running.Execute(t, "CREATE TABLE minutes (id serial PRIMARY KEY, body text NOT NULL)")
	following, stopFollowing := context.WithCancel(context.Background())
	followed := make(chan error, 1)
	go func() { followed <- database.Follower(company).Run(following) }()
	carriedpostgresql.WaitForABaseBackup(t, company.Destination)
	taking := database.Elsewhere(t)
	live := walstream.LiveDatabase{DataPath: taking.DataPath + "-live", CarriedMajor: 17}
	buildOnceWhatItNeedsIsKept(t, live, company, offsite.ChunkCache{DirectoryPath: filepath.Join(t.TempDir(), "base-chunks")})
	stopFollowing()
	<-followed
	running.Stop(t)
	settings, errorValue := os.OpenFile(filepath.Join(live.DataPath, "postgresql.auto.conf"), os.O_APPEND|os.O_WRONLY, 0o600)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	settings.WriteString("synchronous_standby_names = ''\n")
	settings.Close()

	copyRunning := taking.StartTheLiveCopy(t, live.DataPath)
	taking.RunTheDataService(t, "postgres-promote")
	copyRunning.Stop(t)
	if errorValue := live.MoveTo(taking.DataPath); errorValue != nil {
		t.Fatal(errorValue)
	}

	if required := taking.Start(t).Query(t, "SHOW synchronous_standby_names"); required != walstream.StandbyName {
		t.Fatalf("a copy an earlier release built commits without waiting for %q once promoted (it waits for %q)", walstream.StandbyName, required)
	}
}

func TestALiveCopyOfADatabaseTheCompanyMadeAgainIsBehind(t *testing.T) {
	database := carriedpostgresql.Find(t)
	company := carriedpostgresql.ACompanyStore(t)
	first := database.Start(t)
	stopFollowingTheFirst := followInto(database, company)
	carriedpostgresql.WaitForABaseBackup(t, company.Destination)
	taking := database.Elsewhere(t)
	live := walstream.LiveDatabase{DataPath: taking.DataPath + "-live", CarriedMajor: 17}
	buildOnceWhatItNeedsIsKept(t, live, company, offsite.ChunkCache{DirectoryPath: filepath.Join(t.TempDir(), "base-chunks")})
	stopFollowingTheFirst()
	first.Stop(t)
	built, errorValue := walstream.NewestBaseBackup(context.Background(), company.Destination)
	if errorValue != nil {
		t.Fatal(errorValue)
	}

	madeAgain := database.Elsewhere(t)
	madeAgain.Start(t)
	stopFollowingTheSecond := followInto(madeAgain, company)
	defer stopFollowingTheSecond()
	for deadline := time.Now().Add(time.Minute); ; time.Sleep(200 * time.Millisecond) {
		newest, errorValue := walstream.NewestBaseBackup(context.Background(), company.Destination)
		if errorValue == nil && newest.SystemID != built.SystemID {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("the database made again kept no base backup within a minute")
		}
	}

	if _, errorValue := live.KeepUp(context.Background(), company.Destination, company.Keyring); !errors.Is(errorValue, walstream.ErrLiveDatabaseBehind) {
		t.Fatalf("a copy of system %s kept up with a company whose database was made again, giving %v, want it behind so it is built again", built.SystemID, errorValue)
	}
}

func followInto(database carriedpostgresql.Database, company carriedpostgresql.Company) func() {
	following, stop := context.WithCancel(context.Background())
	followed := make(chan error, 1)
	go func() { followed <- database.Follower(company).Run(following) }()
	return func() {
		stop()
		<-followed
	}
}

func buildOnceWhatItNeedsIsKept(t *testing.T, live walstream.LiveDatabase, company carriedpostgresql.Company, cache offsite.ChunkCache) {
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
