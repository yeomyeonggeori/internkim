package walstream_test

import (
	"context"
	"fmt"
	"path/filepath"
	"testing"
	"time"

	"github.com/jackc/pglogrepl"

	"github.com/yeomyeonggeori/internkim/internal/offsite"
	"github.com/yeomyeonggeori/internkim/internal/walstream"
	"github.com/yeomyeonggeori/internkim/internal/walstream/carriedpostgresql"
)

const largestPieceBytes = 8 * 1024 * 1024

func TestALiveCopyFollowsAHolderWhoseTimelineBranchedPastTheFirstPieceOfItsSegment(t *testing.T) {
	database := carriedpostgresql.Find(t)
	company := carriedpostgresql.ACompanyStore(t)
	first := database.Start(t)
	first.Execute(t, "CREATE TABLE minutes (id serial PRIMARY KEY, body text NOT NULL)")
	stopFollowingTheFirst := followInto(database, company)
	carriedpostgresql.WaitForABaseBackup(t, company.Destination)
	following, live := aRunningLiveCopy(t, database, company)
	writeUntilTheSegmentHoldsMoreThanAPiece(t, first)
	stopFollowingTheFirst()
	first.Stop(t)

	second := aHolderPromotedFromTheNewestBaseBackup(t, database, company)
	stopFollowingTheSecond := followInto(second.Database, company)
	second.Execute(t, "SET synchronous_commit TO local", "INSERT INTO minutes (body) VALUES ('acknowledged on the timeline the second holder branched')")
	waitUntilTheStoreKeepsWhatItWrote(t, company, second)
	stopFollowingTheSecond()

	waitUntilItAnswers(t, following, "SELECT count(*) FROM minutes WHERE body LIKE 'acknowledged on the timeline%'", "1", func() { keepUp(t, live, company) })
}

func TestALiveCopyThatLostItsPowerStartsAgainAfterAHolderBranchedFromABaseBackupOnALaterTimeline(t *testing.T) {
	database := carriedpostgresql.Find(t)
	company := carriedpostgresql.ACompanyStore(t)
	first := database.Start(t)
	first.Execute(t, "CREATE TABLE minutes (id serial PRIMARY KEY, body text NOT NULL)")
	stopFollowingTheFirst := followInto(database, company)
	carriedpostgresql.WaitForABaseBackup(t, company.Destination)
	following, live := aRunningLiveCopy(t, database, company)
	stopFollowingTheFirst()
	first.Stop(t)

	second := aHolderPromotedFromTheNewestBaseBackup(t, database, company)
	stopFollowingTheSecond := followInto(second.Database, company)
	waitForABaseBackupOnTimeline(t, company, 2)
	second.Execute(t, "SET synchronous_commit TO local", "INSERT INTO minutes (body) VALUES ('on timeline 2')")
	waitUntilTheStoreKeepsWhatItWrote(t, company, second)
	waitUntilItAnswers(t, following, "SELECT count(*) FROM minutes", "1", func() { keepUp(t, live, company) })
	stopFollowingTheSecond()
	second.Stop(t)

	third := aHolderPromotedFromTheNewestBaseBackup(t, database, company)
	stopFollowingTheThird := followInto(third.Database, company)
	third.Execute(t, "SET synchronous_commit TO local", "INSERT INTO minutes (body) VALUES ('on timeline 3')")
	waitUntilTheStoreKeepsWhatItWrote(t, company, third)
	stopFollowingTheThird()
	following.LosePower(t)
	keepUp(t, live, company)

	startedAgain := following.StartTheLiveCopy(t, live.DataPath)
	waitUntilItAnswers(t, startedAgain, "SELECT count(*) FROM minutes", "2", func() { keepUp(t, live, company) })
}

func TestADatabaseIsOlderThanTheLogOnceAnotherHolderWroteOnALaterTimeline(t *testing.T) {
	database := carriedpostgresql.Find(t)
	company := carriedpostgresql.ACompanyStore(t)
	first := database.Start(t)
	first.Execute(t, "CREATE TABLE minutes (id serial PRIMARY KEY, body text NOT NULL)")
	stopFollowingTheFirst := followInto(database, company)
	carriedpostgresql.WaitForABaseBackup(t, company.Destination)
	waitUntilTheStoreKeepsWhatItWrote(t, company, first)
	if isOlderThanTheLogOf(t, company, first) {
		t.Fatal("the database that wrote the whole log counts as older than it")
	}
	stopFollowingTheFirst()
	first.Stop(t)

	second := aHolderPromotedFromTheNewestBaseBackup(t, database, company)
	stopFollowingTheSecond := followInto(second.Database, company)
	second.Execute(t, "SET synchronous_commit TO local", "INSERT INTO minutes (body) VALUES ('while the first holder was off')")
	waitUntilTheStoreKeepsWhatItWrote(t, company, second)
	stopFollowingTheSecond()

	if isOlderThanTheLogOf(t, company, second) {
		t.Fatal("the database on the newest timeline counts as older than the log it wrote")
	}
	if !isOlderThanTheLogOf(t, company, database.Start(t)) {
		t.Fatal("the first holder's database does not count as older than the log another holder wrote on")
	}
}

func isOlderThanTheLogOf(t *testing.T, company carriedpostgresql.Company, running carriedpostgresql.Running) bool {
	t.Helper()
	isOlder, errorValue := walstream.IsOlderThanTheLog(context.Background(), walstream.ReplicationConnection(running.Layout), func(systemID string) walstream.Keeper {
		return walstream.KeptPieces{Destination: company.Destination, SystemID: systemID}
	})
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	return isOlder
}

func aRunningLiveCopy(t *testing.T, database carriedpostgresql.Database, company carriedpostgresql.Company) (carriedpostgresql.Running, walstream.LiveDatabase) {
	t.Helper()
	following := database.Elsewhere(t)
	live := walstream.LiveDatabase{DataPath: following.DataPath + "-live", CarriedMajor: 17}
	buildOnceWhatItNeedsIsKept(t, live, company, offsite.ChunkCache{DirectoryPath: filepath.Join(t.TempDir(), "following-chunks")})
	return following.StartTheLiveCopy(t, live.DataPath), live
}

func aHolderPromotedFromTheNewestBaseBackup(t *testing.T, database carriedpostgresql.Database, company carriedpostgresql.Company) carriedpostgresql.Running {
	t.Helper()
	taking := database.Elsewhere(t)
	live := walstream.LiveDatabase{DataPath: taking.DataPath + "-live", CarriedMajor: 17}
	buildOnceWhatItNeedsIsKept(t, live, company, offsite.ChunkCache{DirectoryPath: filepath.Join(t.TempDir(), "taking-chunks")})
	copyRunning := taking.StartTheLiveCopy(t, live.DataPath)
	taking.RunTheDataService(t, "postgres-promote")
	copyRunning.Stop(t)
	if errorValue := live.MoveTo(taking.DataPath); errorValue != nil {
		t.Fatal(errorValue)
	}
	return taking.Start(t)
}

func writeUntilTheSegmentHoldsMoreThanAPiece(t *testing.T, running carriedpostgresql.Running) {
	t.Helper()
	for {
		written, errorValue := pglogrepl.ParseLSN(running.Query(t, "SELECT pg_current_wal_insert_lsn()"))
		if errorValue != nil {
			t.Fatal(errorValue)
		}
		if written%walSegmentBytes > largestPieceBytes+walSegmentBytes/16 {
			return
		}
		running.Execute(t, "INSERT INTO minutes (body) SELECT repeat('a long minute ', 80) FROM generate_series(1, 1000)")
	}
}

const walSegmentBytes = 16 * 1024 * 1024

func waitForABaseBackupOnTimeline(t *testing.T, company carriedpostgresql.Company, timeline int32) {
	t.Helper()
	for deadline := time.Now().Add(time.Minute); time.Now().Before(deadline); time.Sleep(200 * time.Millisecond) {
		if newest, errorValue := walstream.NewestBaseBackup(context.Background(), company.Destination); errorValue == nil && newest.Timeline == timeline {
			return
		}
	}
	t.Fatalf("no base backup on timeline %d was kept within a minute", timeline)
}

func waitUntilTheStoreKeepsWhatItWrote(t *testing.T, company carriedpostgresql.Company, holder carriedpostgresql.Running) {
	t.Helper()
	written, errorValue := pglogrepl.ParseLSN(holder.Query(t, "SELECT pg_current_wal_flush_lsn()"))
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	timeline := holder.Query(t, "SELECT timeline_id FROM pg_control_checkpoint()")
	systemID := holder.Query(t, "SELECT system_identifier FROM pg_control_system()")
	kept := walstream.KeptPieces{Destination: company.Destination, SystemID: systemID}
	for deadline := time.Now().Add(30 * time.Second); time.Now().Before(deadline); time.Sleep(100 * time.Millisecond) {
		newestTimeline, isFound, errorValue := kept.NewestTimeline(context.Background())
		if errorValue != nil || !isFound || fmt.Sprint(newestTimeline) != timeline {
			continue
		}
		end, _, errorValue := kept.NewestEnd(context.Background(), newestTimeline)
		if errorValue == nil && end >= written {
			return
		}
	}
	t.Fatalf("the store did not keep the WAL to %s on timeline %s within 30 seconds", written, timeline)
}

func keepUp(t *testing.T, live walstream.LiveDatabase, company carriedpostgresql.Company) {
	t.Helper()
	if _, errorValue := live.KeepUp(context.Background(), company.Destination, company.Keyring); errorValue != nil {
		t.Fatal(errorValue)
	}
}
