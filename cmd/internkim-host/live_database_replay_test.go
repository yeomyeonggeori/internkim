package main

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pglogrepl"

	"github.com/yeomyeonggeori/internkim/internal/box"
	"github.com/yeomyeonggeori/internkim/internal/offsite"
	"github.com/yeomyeonggeori/internkim/internal/walstream"
	"github.com/yeomyeonggeori/internkim/internal/walstream/carriedpostgresql"
)

const theBudgetATakeOverHadForACopyThatTakesNoConnections = 50 * time.Second

func TestATakeOverBuildsAgainACopyThatTakesNoConnectionsWithoutWaitingOutTheOldBudget(t *testing.T) {
	database := carriedpostgresql.Find(t)
	company := carriedpostgresql.ACompanyStore(t)
	keepACompanysLogReachingPastItsBaseBackupsSegment(t, database, company)
	taking := database.Elsewhere(t)
	live := walstream.LiveDatabase{DataPath: taking.DataPath + "-live", CarriedMajor: 17}
	buildTheLiveCopy(t, live, company)
	zeroTheFirstPageOf(t, live, 0x2000000)

	started := time.Now()
	promoted := theLiveCopyPromotedInto(t, taking, live, theLiveCopyServiceOf(t, taking, live), company)
	took := time.Since(started)

	if answered := promoted.Query(t, "SELECT count(*) FROM minutes"); answered != "2" {
		t.Fatalf("the take-over promoted a copy holding %s rows, want both the holder acknowledged", answered)
	}
	if took >= theBudgetATakeOverHadForACopyThatTakesNoConnections {
		t.Fatalf("the take-over took %s, waiting on a copy that could not read its own checkpoint", took)
	}
}

func TestATakeOverNeverPromotesACopyThatStandsStillShortOfTheKeptWAL(t *testing.T) {
	database := carriedpostgresql.Find(t)
	company := carriedpostgresql.ACompanyStore(t)
	keepACompanysLogReachingPastItsBaseBackupsSegment(t, database, company)
	taking := database.Elsewhere(t)
	live := walstream.LiveDatabase{DataPath: taking.DataPath + "-live", CarriedMajor: 17}
	buildTheLiveCopy(t, live, company)
	zeroTheFirstPageOf(t, live, 0x3000000)

	promoted := theLiveCopyPromotedInto(t, taking, live, theLiveCopyServiceOf(t, taking, live), company)

	if answered := promoted.Query(t, "SELECT body FROM minutes ORDER BY id"); answered != "kept in the base backup's segment\nkept in the segment after it" {
		t.Fatalf("the take-over promoted a copy holding %q, so it ended recovery where the copy stood and dropped what the holder acknowledged after", answered)
	}
}

func TestAFollowerWhoseCopyStandsStillHasNotFollowedTheLogUntilItIsBuiltAgain(t *testing.T) {
	database := carriedpostgresql.Find(t)
	company := carriedpostgresql.ACompanyStore(t)
	holder := database.Start(t)
	holder.Execute(t, "CREATE TABLE minutes (id serial PRIMARY KEY, body text NOT NULL)")
	followTheCarriedPostgreSQL(t, database, company)
	carriedpostgresql.WaitForABaseBackup(t, company.Destination)
	following := database.Elsewhere(t)
	live := walstream.LiveDatabase{DataPath: following.DataPath + "-live", CarriedMajor: 17}
	service := theLiveCopyServiceOf(t, following, live)
	copyFollowing := &liveDatabaseFollowing{live: live, service: service, waitAfterABuild: time.Second, standingAllowance: time.Hour}
	kept := keptOffTheBox{destination: company.Destination, keyring: company.Keyring, holdsTheCompanyKey: true}
	aRound := func() error {
		errorValue := copyFollowing.keepLive(context.Background(), kept)
		time.Sleep(time.Second)
		return errorValue
	}
	roundsUntilItFollowed := func() {
		t.Helper()
		var errorValue error
		for range 30 {
			if errorValue = aRound(); errorValue == nil {
				return
			}
		}
		t.Fatalf("thirty rounds passed and the copy never followed the log: %v", errorValue)
	}
	roundsUntilItFollowed()
	holder.Execute(t, "INSERT INTO minutes (body) VALUES ('replayed before the copy stood still')")
	written, errorValue := pglogrepl.ParseLSN(holder.Query(t, "SELECT pg_current_wal_flush_lsn()"))
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	for range 30 {
		if replay, _ := service.replay(context.Background()); replay.Answers && replay.Position >= written {
			break
		}
		aRound()
	}

	standsAt := replayedSegmentOf(t, copyFollowing)
	zeroTheFirstPageOf(t, live, standsAt)
	holder.Execute(t, "INSERT INTO minutes (body) VALUES ('written once the copy can no longer read its segment')")
	aRound()
	for round := range 3 {
		if errorValue := aRound(); !errors.Is(errorValue, errTheLiveCopyHasNotReplayed) {
			t.Fatalf("round %d after the copy stood still in the segment at %s answered %v, so the follower would be reported as having followed the log", round+1, standsAt, errorValue)
		}
	}

	copyFollowing.standingAllowance = time.Second
	roundsUntilItFollowed()
	if answered, _ := service.replay(context.Background()); !answered.Answers {
		t.Fatal("the follower counted as having followed the log with a copy that takes no connections")
	}
}

func TestACopyThatIdledCaughtUpIsNotRebuiltOnTheFirstRoundThatGivesItWAL(t *testing.T) {
	caughtUp := walstream.Replay{Answers: true, Position: 0x3000100}
	builds := 0
	following := &liveDatabaseFollowing{
		live:              walstream.LiveDatabase{DataPath: t.TempDir()},
		service:           aServiceThatReplays(&caughtUp, &builds, nil),
		standingAllowance: firstStandingAllowance,
		watched:           replayWatch{last: caughtUp, movedAt: time.Now().Add(-time.Hour)},
	}

	if errorValue := following.requireTheReplayOf(context.Background(), keptOffTheBox{}, walstream.Position{Timeline: 1, LSN: 0x3000100}); errorValue != nil {
		t.Fatalf("a caught-up copy answered %v", errorValue)
	}
	errorValue := following.requireTheReplayOf(context.Background(), keptOffTheBox{}, walstream.Position{Timeline: 1, LSN: 0x3000200})

	if !errors.Is(errorValue, errTheLiveCopyHasNotReplayed) || builds != 0 {
		t.Fatalf("one round after an hour of idling caught up, the copy answered %v and was built %d times, so its idle hour counted as standing still", errorValue, builds)
	}
}

func TestTheRoundAfterOneThatWroteNothingHasNotFollowedTheLog(t *testing.T) {
	replayed := walstream.Replay{Answers: true, Position: 0x3000000}
	builds := 0
	refusals := []error{errors.New("the store refused the base backup")}
	following := &liveDatabaseFollowing{
		live:              walstream.LiveDatabase{DataPath: filepath.Join(t.TempDir(), "live")},
		service:           aServiceThatReplays(&replayed, &builds, &refusals),
		standingAllowance: time.Hour,
	}
	aRound := func() error { return following.keepLive(context.Background(), keptOffTheBox{}) }

	if errorValue := aRound(); errorValue == nil {
		t.Fatal("a round whose build the store refused answered as followed")
	}
	if errorValue := aRound(); !errors.Is(errorValue, errTheLiveCopyHasNotReplayed) {
		t.Fatalf("the round after one that wrote nothing answered %v, though nothing says the copy replayed what the failed round listed", errorValue)
	}
	if errorValue := aRound(); errorValue != nil {
		t.Fatalf("a round after one that wrote what the copy replayed answered %v", errorValue)
	}
}

func TestACopyStartingUpMovesWhilePostgreSQLOpensItsNextSegment(t *testing.T) {
	now := time.Now()
	watched := replayWatch{}.after(walstream.Replay{StartingUp: true, Activity: "postgres: startup recovering 000000010000000000000002"}, now.Add(-time.Minute))
	watched = watched.after(walstream.Replay{StartingUp: true, Activity: "postgres: startup recovering 000000010000000000000003"}, now)
	if watched.standsStillFor(now) != 0 {
		t.Fatal("a copy whose startup process opened its next segment was counted as standing still")
	}
	if budgetAtATakeOver(walstream.Replay{StartingUp: true}) <= budgetAtATakeOver(walstream.Replay{}) {
		t.Fatal("a copy that is starting up gets no more time than one that does not listen at all")
	}
}

func TestACopyThatCannotReadItsCheckpointIsSeenStartingUpAndStandingStill(t *testing.T) {
	database := carriedpostgresql.Find(t)
	company := carriedpostgresql.ACompanyStore(t)
	keepACompanysLogReachingPastItsBaseBackupsSegment(t, database, company)
	taking := database.Elsewhere(t)
	live := walstream.LiveDatabase{DataPath: taking.DataPath + "-live", CarriedMajor: 17}
	buildTheLiveCopy(t, live, company)
	zeroTheFirstPageOf(t, live, 0x2000000)
	service := theLiveCopyServiceOf(t, taking, live)
	if errorValue := service.start(); errorValue != nil {
		t.Fatal(errorValue)
	}

	var replay walstream.Replay
	for deadline := time.Now().Add(10 * time.Second); time.Now().Before(deadline) && !replay.StartingUp; time.Sleep(200 * time.Millisecond) {
		replay, _ = service.replay(context.Background())
	}
	if !replay.StartingUp || !strings.Contains(replay.Activity, "startup") {
		t.Fatalf("a copy that cannot read its checkpoint was read as %+v, want it starting up with its startup process named", replay)
	}
	time.Sleep(6 * time.Second)
	if again, _ := service.replay(context.Background()); again != replay {
		t.Fatalf("a copy that cannot read its checkpoint moved from %+v to %+v", replay, again)
	}
}

func aServiceThatReplays(replay *walstream.Replay, builds *int, refusals *[]error) liveDatabaseService {
	return liveDatabaseService{
		start:   func() error { return nil },
		stop:    func() error { return nil },
		promote: func() error { return nil },
		replay:  func(context.Context) (walstream.Replay, error) { return *replay, nil },
		build: func(context.Context, offsite.Destination, box.Keyring) (walstream.LiveProgress, error) {
			*builds++
			if refusals != nil && len(*refusals) > 0 {
				refused := (*refusals)[0]
				*refusals = (*refusals)[1:]
				return walstream.LiveProgress{}, refused
			}
			return walstream.LiveProgress{Through: walstream.Position{Timeline: 1, LSN: replay.Position}}, nil
		},
	}
}

func keepACompanysLogReachingPastItsBaseBackupsSegment(t *testing.T, database carriedpostgresql.Database, company carriedpostgresql.Company) {
	t.Helper()
	holder := database.Start(t)
	holder.Execute(t, "CREATE TABLE minutes (id serial PRIMARY KEY, body text NOT NULL)")
	stopFollowing := followTheCarriedPostgreSQL(t, database, company)
	carriedpostgresql.WaitForABaseBackup(t, company.Destination)
	holder.Execute(t, "INSERT INTO minutes (body) VALUES ('kept in the base backup''s segment')", "SELECT pg_switch_wal()", "INSERT INTO minutes (body) VALUES ('kept in the segment after it')")
	waitUntilKept(t, company, holder)
	stopFollowing()
	holder.Stop(t)
}

func waitUntilKept(t *testing.T, company carriedpostgresql.Company, holder carriedpostgresql.Running) {
	t.Helper()
	written, errorValue := pglogrepl.ParseLSN(holder.Query(t, "SELECT pg_current_wal_flush_lsn()"))
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	kept := walstream.KeptPieces{Destination: company.Destination, SystemID: holder.Query(t, "SELECT system_identifier FROM pg_control_system()")}
	for deadline := time.Now().Add(30 * time.Second); time.Now().Before(deadline); time.Sleep(100 * time.Millisecond) {
		if end, isFound, errorValue := kept.NewestEnd(context.Background(), 1); errorValue == nil && isFound && end >= written {
			return
		}
	}
	t.Fatalf("the store did not keep the WAL to %s within 30 seconds", written)
}

func zeroTheFirstPageOf(t *testing.T, live walstream.LiveDatabase, segmentStart pglogrepl.LSN) {
	t.Helper()
	segment, errorValue := os.OpenFile(filepath.Join(live.DataPath, "pg_wal", fmt.Sprintf("00000001%08X%08X", uint64(segmentStart)>>32, uint64(segmentStart)%(1<<32)/(16*1024*1024))), os.O_WRONLY, 0)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	defer segment.Close()
	if _, errorValue := segment.WriteAt(make([]byte, 8192), 0); errorValue != nil {
		t.Fatal(errorValue)
	}
}

func replayedSegmentOf(t *testing.T, following *liveDatabaseFollowing) pglogrepl.LSN {
	t.Helper()
	replay, errorValue := following.service.replay(context.Background())
	if errorValue != nil || !replay.Answers {
		t.Fatal(errors.Join(errorValue, errors.New("the copy takes no connections")))
	}
	return replay.Position - replay.Position%(16*1024*1024)
}
