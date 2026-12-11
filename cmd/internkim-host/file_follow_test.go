package main

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/companyhost"
	"github.com/yeomyeonggeori/internkim/internal/filestream"
	"github.com/yeomyeonggeori/internkim/internal/hostbackup"
	"github.com/yeomyeonggeori/internkim/internal/offsite"
	"github.com/yeomyeonggeori/internkim/internal/walstream/carriedpostgresql"
)

type aHolderKeepingItsFiles struct {
	root    string
	barrier *filestream.Barrier
}

func aHolderJournaling(t *testing.T, company carriedpostgresql.Company) aHolderKeepingItsFiles {
	t.Helper()
	holder := aHolderKeepingItsFiles{root: t.TempDir()}
	writeAFile(t, filepath.Join(holder.root, "companies", "example", "roster.json"), "첫 명단")
	holder.barrier = filestream.NewBarrier(holder.root, "state")
	if errorValue := holder.barrier.Prepare(); errorValue != nil {
		t.Fatal(errorValue)
	}
	journaling, stop := context.WithCancel(context.Background())
	ended := make(chan error, 1)
	go func() {
		ended <- filestream.Follower{
			Roots:                []hostbackup.FileRoot{{Role: "state", Path: holder.root, KeptByThisBox: []string{filestream.BarrierDirectoryName}}},
			Journal:              filestream.Journal{Destination: company.Destination},
			Keyring:              company.Keyring,
			ScratchDirectoryPath: t.TempDir(),
			Barrier:              holder.barrier,
		}.Run(journaling)
	}()
	t.Cleanup(func() {
		stop()
		<-ended
	})
	return holder
}

func (holder aHolderKeepingItsFiles) writes(t *testing.T, relative string, contents string) {
	t.Helper()
	writeAFile(t, filepath.Join(holder.root, relative), contents)
	asking, stopAsking := context.WithTimeout(context.Background(), 10*time.Second)
	defer stopAsking()
	if errorValue := holder.barrier.Wait(asking); errorValue != nil {
		t.Fatalf("the holder was never told %s was kept: %v", relative, errorValue)
	}
}

func writeAFile(t *testing.T, filePath string, contents string) {
	t.Helper()
	if errorValue := os.MkdirAll(filepath.Dir(filePath), 0o700); errorValue != nil {
		t.Fatal(errorValue)
	}
	if errorValue := os.WriteFile(filePath, []byte(contents), 0o600); errorValue != nil {
		t.Fatal(errorValue)
	}
}

type projections struct {
	count    int
	failures int
}

func aFollowerOf(t *testing.T, projected *projections) *fileJournalFollowing {
	t.Helper()
	following := t.TempDir()
	writeAFile(t, filepath.Join(following, "box", "identity.json"), "this box")
	return &fileJournalFollowing{
		roots:    []hostbackup.FileRoot{{Role: "state", Path: following, KeptByThisBox: []string{"box", filestream.BarrierDirectoryName}}},
		followed: filestream.Followed{Path: filepath.Join(t.TempDir(), "followed.json")},
		cache:    offsite.ChunkCache{DirectoryPath: filepath.Join(t.TempDir(), "file-chunks")},
		projectThePeople: func(unresolved []hostbackup.Ownership) ([]hostbackup.Ownership, error) {
			if projected.failures > 0 {
				projected.failures--
				return nil, errors.New("blueclaw-posix-helper sync could not make an account")
			}
			projected.count++
			return unresolved, nil
		},
	}
}

func (following *fileJournalFollowing) holds(relative string) string {
	held, _ := os.ReadFile(filepath.Join(following.roots[0].Path, relative))
	return string(held)
}

func catchUpUntilItHolds(t *testing.T, following *fileJournalFollowing, kept keptOffTheBox, relative string, wanted string) {
	t.Helper()
	for range 100 {
		if errorValue := following.catchUp(context.Background(), kept); isWorthSaying(context.Background(), errorValue) {
			t.Fatal(errorValue)
		}
		if following.holds(relative) == wanted {
			return
		}
		time.Sleep(100 * time.Millisecond)
	}
	t.Fatalf("the follower holds %s as %q, never %q", relative, following.holds(relative), wanted)
}

func TestAFollowerKeepsTheHoldersFilesAsTheyAreKeptAndProjectsItsPeopleOnlyWhenSomethingCame(t *testing.T) {
	company := carriedpostgresql.ACompanyStore(t)
	holder := aHolderJournaling(t, company)
	projected := &projections{}
	following := aFollowerOf(t, projected)
	kept := keptOffTheBox{destination: company.Destination, keyring: company.Keyring, holdsTheCompanyKey: true}

	catchUpUntilItHolds(t, following, kept, "companies/example/roster.json", "첫 명단")
	holder.writes(t, "companies/example/roster.json", "두 번째 명단")
	catchUpUntilItHolds(t, following, kept, "companies/example/roster.json", "두 번째 명단")
	projectedOnceCaughtUp := projected.count
	if errorValue := following.catchUp(context.Background(), kept); errorValue != nil {
		t.Fatal(errorValue)
	}

	if following.holds("box/identity.json") != "this box" {
		t.Errorf("following the holder's files changed this box's own identity to %q", following.holds("box/identity.json"))
	}
	if projected.count != projectedOnceCaughtUp || projected.count == 0 {
		t.Errorf("the people were projected %d times, then %d after a round that brought nothing", projectedOnceCaughtUp, projected.count)
	}
}

func TestATakeOverReplaysOnlyWhatCameAfterWhereTheFollowerGot(t *testing.T) {
	company := carriedpostgresql.ACompanyStore(t)
	holder := aHolderJournaling(t, company)
	following := aFollowerOf(t, &projections{})
	kept := keptOffTheBox{destination: company.Destination, keyring: company.Keyring, holdsTheCompanyKey: true}
	catchUpUntilItHolds(t, following, kept, "companies/example/roster.json", "첫 명단")
	holder.writes(t, "companies/example/minutes.md", "the holder's last minutes")

	var extracted hostbackup.ExtractionReport
	replayed, errorValue := following.forTheTakeOver(kept).Replay(false, companyhost.ApplyingTheFileJournalOnto(following.roots, &extracted))

	if errorValue != nil {
		t.Fatal(errorValue)
	}
	if replayed != 1 || following.holds("companies/example/minutes.md") != "the holder's last minutes" {
		t.Fatalf("the take-over replayed %d entries and holds the minutes as %q, want the one entry the follower had not applied", replayed, following.holds("companies/example/minutes.md"))
	}
}

func TestAFollowerWhosePeopleCouldNotBeProjectedWaitsAndRetriesOnlyTheProjection(t *testing.T) {
	company := carriedpostgresql.ACompanyStore(t)
	aHolderJournaling(t, company)
	projected := &projections{failures: 1}
	following := aFollowerOf(t, projected)
	kept := keptOffTheBox{destination: company.Destination, keyring: company.Keyring, holdsTheCompanyKey: true}
	var errorValue error
	for range 100 {
		if errorValue = following.catchUp(context.Background(), kept); isWorthSaying(context.Background(), errorValue) {
			break
		}
		time.Sleep(100 * time.Millisecond)
	}
	if errorValue == nil {
		t.Fatal("the projection that fails was never reached")
	}
	writeAFile(t, filepath.Join(following.roots[0].Path, "written-after-the-round"), "a full entry applied again would remove this")
	if errorValue := following.catchUp(context.Background(), kept); !errors.Is(errorValue, errFollowedAgainLater) {
		t.Fatalf("the round right after a failed one gave %v, want it to wait", errorValue)
	}
	following.followAgainAt = time.Time{}

	if errorValue := following.catchUp(context.Background(), kept); errorValue != nil {
		t.Fatal(errorValue)
	}

	if following.holds("written-after-the-round") == "" {
		t.Error("the round after a failed projection applied the full entry again")
	}
	if position := following.followed.Position(company.Destination.CompanyID); projected.count != 1 || position.IsProjectionOwed || position.Sequence == 0 {
		t.Errorf("projected %d times and kept %+v, want one projection and nothing owed", projected.count, position)
	}
}

func TestATakeOverForgetsWhereItFollowedBeforeAnyServiceStarts(t *testing.T) {
	followed := filestream.Followed{Path: filepath.Join(t.TempDir(), "followed.json")}
	if errorValue := followed.Keep(carriedpostgresql.CompanyID, filestream.FollowedPosition{Sequence: 7}); errorValue != nil {
		t.Fatal(errorValue)
	}
	wasKeptWhenStarting := true

	errorValue := forgettingWhereItFollowedBeforeStarting(followed, func(string) error {
		wasKeptWhenStarting = followed.IsKept()
		return nil
	})(carriedpostgresql.CompanyID)

	if errorValue != nil || wasKeptWhenStarting {
		t.Fatalf("the services started while this box still said it held the journal through 7 (%v)", errorValue)
	}
}

func TestAFollowerThatCannotReachTheStoreTriesAgainNextRoundAndWaitsOnlyForWhatFailsOnItsDisk(t *testing.T) {
	company := carriedpostgresql.ACompanyStore(t)
	aHolderJournaling(t, company)
	projected := &projections{}
	following := aFollowerOf(t, projected)
	kept := keptOffTheBox{destination: company.Destination, keyring: company.Keyring, holdsTheCompanyKey: true}
	unreachable := kept
	unreachable.destination.Store.ProjectURL = "http://127.0.0.1:1"

	for range 3 {
		if errorValue := following.catchUp(context.Background(), unreachable); !isWorthSaying(context.Background(), errorValue) {
			t.Fatalf("a round that could not reach the store gave %v, want the store's error", errorValue)
		}
	}
	if following.waitAfterAFailure != 0 || !following.followAgainAt.IsZero() {
		t.Fatalf("a store out of reach set a wait of %s, want the next round to try again", following.waitAfterAFailure)
	}

	projected.failures = 1
	var errorValue error
	for range 100 {
		if errorValue = following.catchUp(context.Background(), kept); isWorthSaying(context.Background(), errorValue) {
			break
		}
		time.Sleep(100 * time.Millisecond)
	}
	if following.waitAfterAFailure != firstWaitAfterAFailedRound {
		t.Fatalf("a projection that failed (%v) set a wait of %s, want %s", errorValue, following.waitAfterAFailure, firstWaitAfterAFailedRound)
	}
	following.followAgainAt = time.Time{}
	if errorValue := following.catchUp(context.Background(), kept); errorValue != nil && isWorthSaying(context.Background(), errorValue) {
		t.Fatal(errorValue)
	}
	if following.waitAfterAFailure != 0 {
		t.Fatalf("a round that succeeded left a wait of %s for the next failure to double", following.waitAfterAFailure)
	}
}

func TestAFollowerOfACompanyWithNoFullEntryYetHoldsNothingAndSaysNothing(t *testing.T) {
	company := carriedpostgresql.ACompanyStore(t)
	following := aFollowerOf(t, &projections{})
	kept := keptOffTheBox{destination: company.Destination, keyring: company.Keyring, holdsTheCompanyKey: true}

	errorValue := following.catchUp(context.Background(), kept)

	if !errors.Is(errorValue, filestream.ErrNoFullEntry) || isWorthSaying(context.Background(), errorValue) {
		t.Fatalf("a round over a journal with no full entry gave %v, want the quiet error that keeps it from reporting it followed", errorValue)
	}
}
