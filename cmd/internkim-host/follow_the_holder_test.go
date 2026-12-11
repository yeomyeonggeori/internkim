package main

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/box"
	"github.com/yeomyeonggeori/internkim/internal/walstream/carriedpostgresql"
)

var followedFoldersDefinition = regexp.MustCompile(`(?s)create (?:or replace )?function internal\.log_folders_a_follower_lists\(\)[^$]*\$\$\s*select array\[([^\]]*)\]`)

func TestTheRecordJudgesAFollowerOverTheFoldersItLists(t *testing.T) {
	migrations, errorValue := filepath.Glob(filepath.Join("..", "..", "supabase", "migrations", "*.sql"))
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	slices.Sort(migrations)
	recorded := []string{}
	for _, migration := range migrations {
		contents, errorValue := os.ReadFile(migration)
		if errorValue != nil {
			t.Fatal(errorValue)
		}
		for _, defined := range followedFoldersDefinition.FindAllStringSubmatch(string(contents), -1) {
			recorded = foldersOf(defined[1])
		}
	}
	if !slices.Equal(recorded, followedFolders) {
		t.Fatalf("internal.log_folders_a_follower_lists() names %v, and a follower lists %v", recorded, followedFolders)
	}
}

func foldersOf(arrayLiteral string) []string {
	folders := []string{}
	for _, quoted := range strings.Split(arrayLiteral, ",") {
		folders = append(folders, strings.Trim(strings.TrimSpace(quoted), "'"))
	}
	return folders
}

type reportedFollowing struct {
	times []time.Time
}

func (reported *reportedFollowing) following(t *testing.T, company carriedpostgresql.Company) box.Following {
	t.Helper()
	following := box.Following{
		Keyring: company.Keyring,
		ReportFollowed: func(_ context.Context, followedThrough time.Time) error {
			reported.times = append(reported.times, followedThrough)
			return nil
		},
	}
	accessToken, errorValue := company.Destination.Store.AccessToken()
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	following.Session.Session.AccessToken = accessToken
	following.Session.Configuration.CentralPlane.ProjectURL = company.Destination.Store.ProjectURL
	following.Session.Configuration.CentralPlane.PublishableKey = company.Destination.Store.PublishableKey
	following.Session.Configuration.Company.ID = company.Destination.CompanyID
	return following
}

func roundsThat(databaseError *error, filesError *error) followingRounds {
	return followingRounds{
		keepTheDatabaseLive:  listingAndFailingWith("wal/7000/", databaseError),
		followTheFileJournal: listingAndFailingWith("file-journal/", filesError),
	}
}

func listingAndFailingWith(folder string, failure *error) func(context.Context, keptOffTheBox) error {
	return func(ctx context.Context, kept keptOffTheBox) error {
		if _, errorValue := kept.destination.Store.List(ctx, kept.destination.CompanyID+"/"+folder); errorValue != nil {
			return errorValue
		}
		return *failure
	}
}

func TestAFollowerReportsOnlyWhatAListingBeforeAWholeRoundSaw(t *testing.T) {
	company := carriedpostgresql.ACompanyStore(t)
	reported := &reportedFollowing{}
	var databaseError, filesError error
	rounds := roundsThat(&databaseError, &filesError)
	keep := func(path string) {
		if errorValue := company.Destination.Store.Put(context.Background(), company.Destination.CompanyID+"/"+path, []byte("sealed")); errorValue != nil {
			t.Fatal(errorValue)
		}
	}
	followOnce := func() { rounds.followOnce(context.Background(), reported.following(t, company)) }

	keep("wal/7000/00000001-0000000001000000-0000000001000100")
	followOnce()
	keep("file-journal/00000000000000000001")
	followOnce()
	filesError = errors.New("the file journal could not be read")
	followOnce()
	filesError = nil
	followOnce()

	if len(reported.times) != 2 {
		t.Fatalf("reported %v, want one report after the second round and one after the fourth, none after a round that failed", reported.times)
	}
	if !reported.times[0].Before(reported.times[1]) {
		t.Fatalf("reported %v: the second report should reach the journal entry the second listing saw", reported.times)
	}
}

func TestEachRoundStartsOnThePeriodHoweverLongTheRoundBeforeTook(t *testing.T) {
	const period, eachRoundTakes = 200 * time.Millisecond, 150 * time.Millisecond
	ctx, stop := context.WithCancel(context.Background())
	defer stop()
	started := []time.Time{}
	startEvery(ctx, period, func() {
		started = append(started, time.Now())
		if len(started) == 5 {
			stop()
		}
		time.Sleep(eachRoundTakes)
	})

	for index := 1; index < len(started); index++ {
		if gap := started[index].Sub(started[index-1]); gap >= period+eachRoundTakes/2 {
			t.Fatalf("round %d started %s after the one before, want about %s: a report is a round behind, and the record counts a follower behind once it is 30 seconds old, so two periods and one round must fit in that", index+1, gap, period)
		}
	}
}
