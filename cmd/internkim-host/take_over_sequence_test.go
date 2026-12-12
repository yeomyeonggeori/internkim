package main

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgconn"

	"github.com/yeomyeonggeori/internkim/internal/box"
	"github.com/yeomyeonggeori/internkim/internal/companyhost"
	"github.com/yeomyeonggeori/internkim/internal/offsite"
	"github.com/yeomyeonggeori/internkim/internal/runtime/blueclaw"
	"github.com/yeomyeonggeori/internkim/internal/walstream"
	"github.com/yeomyeonggeori/internkim/internal/walstream/carriedpostgresql"
)

const (
	aCommitReturnsWithin    = 15 * time.Second
	theSequenceIsWatchedFor = keptOffTheBoxCheckEvery + 5*time.Second
	watchedEvery            = 200 * time.Millisecond
)

func TestATakeOverPromotesTheLiveCopyCommitsHoldsItsLeaseAndNeverReleasesItsFollower(t *testing.T) {
	database := carriedpostgresql.Find(t)
	company := carriedpostgresql.ACompanyStore(t)
	taking := database.Elsewhere(t)
	live := walstream.LiveDatabase{DataPath: taking.DataPath + "-live", CarriedMajor: 17}
	service := theLiveCopyServiceOf(t, taking, live)
	keepTheCompanysLogFrom(t, database, company, func() { buildTheLiveCopy(t, live, company) })

	layout := taking.Layout
	layout.RunPath = filepath.Join(filepath.Dir(taking.DataPath), "run", "internkim")
	place := aBoxTakingOverWith(t, company)
	promoted := theLiveCopyPromotedInto(t, taking, live, service, company)
	if answered := promoted.Query(t, "SELECT body FROM minutes"); answered != "kept by the box that held the company before" {
		t.Fatalf("the promoted live copy holds %q, and the holder kept a row after the copy last caught up", answered)
	}
	watched := watchTheTakeOver(t, promoted, layout)

	if errorValue := runTheRestoresStatements(taking, companyhost.DatabasePreparationStatements("restored-password")+companyhost.MessengerCommunityRehoming("company.example.com")); errorValue != nil {
		t.Fatalf("the statements the restore runs on the rebuilt database did not return: %v", errorValue)
	}
	if host, errorValue := psqlWithin(taking, "\\connect "+blueclaw.BuzzRelayDatabaseName+"\nSELECT host FROM communities;\n"); errorValue != nil || host != "company.example.com" {
		t.Fatalf("the restore left the messenger's community at %q (%v), so its rehoming wrote nothing this test could have waited on", host, errorValue)
	}
	startTheFollowerAsTheBundleDoes(t, place, layout)
	watched.commit(t, "INSERT INTO minutes (body) VALUES ('the agent writes while the take-over waits for it')")
	if errorValue := box.MarkInstalledCompany(place.BoxStatePath, carriedpostgresql.CompanyID); errorValue != nil {
		t.Fatal(errorValue)
	}
	watched.isRestoring.Store(false)
	for ended := time.Now().Add(theSequenceIsWatchedFor); time.Now().Before(ended); time.Sleep(time.Second) {
		watched.commit(t, "INSERT INTO minutes (body) VALUES ('the agent writes once the company is installed')")
	}

	watched.end()
	if watched.longestRefusal() > box.StopAfterTheLastAcceptedSend {
		t.Errorf("the heartbeat was refused for %s once the take-over finished, past the %s a bounded holder may go before it stops", watched.longestRefusal(), box.StopAfterTheLastAcceptedSend)
	}
	if released := watched.releases(); len(released) > 0 {
		t.Errorf("the database stopped waiting for its WAL follower during the take-over (it waited for %v), so it acknowledged commits the store did not keep", released)
	}
}

func keepTheCompanysLogFrom(t *testing.T, database carriedpostgresql.Database, company carriedpostgresql.Company, onceABaseBackupIsKept func()) {
	t.Helper()
	earlier := database.Start(t)
	earlier.Execute(t, "CREATE TABLE minutes (id serial PRIMARY KEY, body text NOT NULL)")
	theMessengerCommunity := "CREATE DATABASE " + blueclaw.BuzzRelayDatabaseName + ";\n\\connect " + blueclaw.BuzzRelayDatabaseName + "\n" +
		"CREATE TABLE communities (host text NOT NULL);\nINSERT INTO communities (host) VALUES ('127.0.0.1:3000');\n"
	if _, errorValue := psqlWithin(database, theMessengerCommunity); errorValue != nil {
		t.Fatal(errorValue)
	}
	following, stopFollowing := context.WithCancel(context.Background())
	followed := make(chan error, 1)
	go func() { followed <- database.Follower(company).Run(following) }()
	carriedpostgresql.WaitForABaseBackup(t, company.Destination)
	onceABaseBackupIsKept()
	earlier.Execute(t, "INSERT INTO minutes (body) VALUES ('kept by the box that held the company before')")
	stopFollowing()
	<-followed
	earlier.Stop(t)
}

func aBoxTakingOverWith(t *testing.T, company carriedpostgresql.Company) offsite.ThisBox {
	t.Helper()
	directory := t.TempDir()
	connectionPath := filepath.Join(directory, "connection.json")
	document := fmt.Sprintf(`{"schemaVersion":1,"appURL":"https://company.example.com",`+
		`"company":{"id":%q,"name":"Example Co","slug":"example"},`+
		`"centralPlane":{"projectURL":%q,"publishableKey":%q},`+
		`"gatewayURL":"wss://gateway.example.com","agentKey":%q}`,
		carriedpostgresql.CompanyID, company.Destination.Store.ProjectURL, company.Destination.Store.PublishableKey, strings.Repeat("a", 64))
	if errorValue := os.WriteFile(connectionPath, []byte(document), 0o600); errorValue != nil {
		t.Fatal(errorValue)
	}
	accessToken, errorValue := company.Destination.Store.AccessToken()
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	accessTokenPath := filepath.Join(directory, "agent-key")
	if errorValue := os.WriteFile(accessTokenPath, []byte(accessToken+"\n"), 0o600); errorValue != nil {
		t.Fatal(errorValue)
	}
	return offsite.ThisBox{BoxStatePath: company.StateDirectoryPath, ConnectionPath: connectionPath, AccessTokenPath: accessTokenPath}
}

func theLiveCopyServiceOf(t *testing.T, taking carriedpostgresql.Database, live walstream.LiveDatabase) liveDatabaseService {
	t.Helper()
	var running *carriedpostgresql.Running
	return liveDatabaseService{
		start: func() error {
			if running == nil {
				started := taking.StartTheLiveCopy(t, live.DataPath)
				running = &started
			}
			return nil
		},
		stop: func() error {
			if running != nil {
				running.Stop(t)
				running = nil
			}
			return nil
		},
		promote: func() error {
			output, errorValue := taking.DataService("postgres-promote").CombinedOutput()
			if errorValue != nil {
				return fmt.Errorf("%w: %s", errorValue, output)
			}
			return nil
		},
		replay: func(ctx context.Context) (walstream.Replay, error) {
			layout := taking.Layout
			layout.DatabaseSocketDirectory = live.DataPath
			return walstream.ReplayOf(ctx, walstream.DatabaseConnection(layout)), nil
		},
		build: func(ctx context.Context, destination offsite.Destination, keyring box.Keyring) (walstream.LiveProgress, error) {
			return live.Build(ctx, destination, keyring, offsite.ChunkCache{DirectoryPath: filepath.Join(t.TempDir(), "live-base-chunks")})
		},
	}
}

func buildTheLiveCopy(t *testing.T, live walstream.LiveDatabase, company carriedpostgresql.Company) {
	t.Helper()
	cache := offsite.ChunkCache{DirectoryPath: filepath.Join(t.TempDir(), "live-base-chunks")}
	var errorValue error
	for range 100 {
		if _, errorValue = live.Build(context.Background(), company.Destination, company.Keyring, cache); errorValue == nil {
			return
		}
		time.Sleep(100 * time.Millisecond)
	}
	t.Fatal(errorValue)
}

func theLiveCopyPromotedInto(t *testing.T, taking carriedpostgresql.Database, live walstream.LiveDatabase, service liveDatabaseService, company carriedpostgresql.Company) carriedpostgresql.Running {
	t.Helper()
	kept := keptOffTheBox{destination: company.Destination, keyring: company.Keyring, holdsTheCompanyKey: true}
	promotionStarted := time.Now()
	if errorValue := promoteTheLiveCopy(context.Background(), live, service, kept, taking.DataPath); errorValue != nil {
		t.Fatal(errorValue)
	}
	t.Logf("the take-over caught the live copy up, promoted it and moved it into place in %s", time.Since(promotionStarted))
	return taking.Start(t)
}

func runTheRestoresStatements(database carriedpostgresql.Database, statements string) error {
	_, errorValue := psqlWithin(database, statements, companyhost.HostStatementsCommitLocally)
	return errorValue
}

func psqlWithin(database carriedpostgresql.Database, statements string, environment ...string) (string, error) {
	psql := database.DataService("psql", "--username", blueclaw.CompanyHostDatabaseUser, "--set", "ON_ERROR_STOP=1", "--quiet", "--tuples-only", "--no-align", "--dbname", "postgres")
	psql.Stdin = strings.NewReader(statements)
	psql.Env = append(os.Environ(), environment...)
	output := &strings.Builder{}
	psql.Stdout, psql.Stderr = output, output
	if errorValue := psql.Start(); errorValue != nil {
		return "", errorValue
	}
	ended := make(chan error, 1)
	go func() { ended <- psql.Wait() }()
	select {
	case errorValue := <-ended:
		if errorValue != nil {
			return "", fmt.Errorf("%w: %s", errorValue, output)
		}
		return strings.TrimSpace(output.String()), nil
	case <-time.After(aCommitReturnsWithin):
		psql.Process.Kill()
		return "", fmt.Errorf("still waiting after %s: %s", aCommitReturnsWithin, output)
	}
}

func startTheFollowerAsTheBundleDoes(t *testing.T, place offsite.ThisBox, layout blueclaw.CompanyHostLayout) {
	t.Helper()
	if errorValue := makeTheSocketDirectory(layout.WALProgressSocketPath(), walProgressSocketDirectoryMode); errorValue != nil {
		t.Fatal(errorValue)
	}
	following, stop := context.WithCancel(context.Background())
	stopped := make(chan struct{})
	go func() {
		defer close(stopped)
		keepWhatTheBoxKeeps(following, place, keptOffTheBoxCheckEvery, func(outer, watched context.Context, kept keptOffTheBox) error {
			return keepTheWAL(outer, watched, kept, layout)
		})
	}()
	t.Cleanup(func() {
		stop()
		<-stopped
	})
}

type watchedTakeOver struct {
	layout      blueclaw.CompanyHostLayout
	isRestoring atomic.Bool
	stop        context.CancelFunc
	stopped     sync.WaitGroup

	mutex        sync.Mutex
	refusedSince time.Time
	longest      time.Duration
	releasedTo   []string
}

func watchTheTakeOver(t *testing.T, rebuilt carriedpostgresql.Running, layout blueclaw.CompanyHostLayout) *watchedTakeOver {
	t.Helper()
	watching, stop := context.WithCancel(context.Background())
	watched := &watchedTakeOver{layout: layout, stop: stop}
	watched.isRestoring.Store(true)
	watched.stopped.Add(2)
	go watched.everyTick(watching, watched.checkTheHeartbeat)
	go watched.everyTick(watching, func(context.Context) { watched.checkTheRequirement(rebuilt) })
	t.Cleanup(watched.end)
	return watched
}

func (watched *watchedTakeOver) everyTick(ctx context.Context, check func(context.Context)) {
	defer watched.stopped.Done()
	for {
		select {
		case <-ctx.Done():
			return
		case <-time.After(watchedEvery):
		}
		check(ctx)
	}
}

func (watched *watchedTakeOver) checkTheHeartbeat(ctx context.Context) {
	asking, cancel := context.WithTimeout(ctx, box.HeartbeatEvery)
	defer cancel()
	isAccepted := walstream.TheLogKeepsUp(asking, watched.layout) == nil || watched.isRestoring.Load()
	now := time.Now()
	watched.mutex.Lock()
	defer watched.mutex.Unlock()
	if isAccepted {
		watched.refusedSince = time.Time{}
		return
	}
	if watched.refusedSince.IsZero() {
		watched.refusedSince = now
	}
	watched.longest = max(watched.longest, now.Sub(watched.refusedSince))
}

func (watched *watchedTakeOver) checkTheRequirement(rebuilt carriedpostgresql.Running) {
	required, isAnswered := rebuilt.TryQuery("SHOW synchronous_standby_names")
	if !isAnswered || required == walstream.StandbyName {
		return
	}
	watched.mutex.Lock()
	defer watched.mutex.Unlock()
	watched.releasedTo = append(watched.releasedTo, required)
}

func (watched *watchedTakeOver) commit(t *testing.T, statement string) {
	t.Helper()
	committing, cancel := context.WithTimeout(context.Background(), aCommitReturnsWithin)
	defer cancel()
	connection, errorValue := pgconn.Connect(committing, walstream.DatabaseConnection(watched.layout))
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	defer connection.Close(context.Background())
	if _, errorValue := connection.Exec(committing, statement).ReadAll(); errorValue != nil || committing.Err() != nil {
		t.Fatalf("a commit did not return within %s: %v", aCommitReturnsWithin, errorValue)
	}
}

func (watched *watchedTakeOver) end() {
	watched.stop()
	watched.stopped.Wait()
}

func (watched *watchedTakeOver) longestRefusal() time.Duration {
	watched.mutex.Lock()
	defer watched.mutex.Unlock()
	return watched.longest
}

func (watched *watchedTakeOver) releases() []string {
	watched.mutex.Lock()
	defer watched.mutex.Unlock()
	return append([]string(nil), watched.releasedTo...)
}

func TestATakeOverPromotesARunningCopyOntoTheTimelineTheLastHolderLeft(t *testing.T) {
	database := carriedpostgresql.Find(t)
	company := carriedpostgresql.ACompanyStore(t)
	kept := keptOffTheBox{destination: company.Destination, keyring: company.Keyring, holdsTheCompanyKey: true}
	first := database.Start(t)
	first.Execute(t, "CREATE TABLE minutes (id serial PRIMARY KEY, body text NOT NULL)", "INSERT INTO minutes (body) VALUES ('kept by the first holder')")
	stopTheFirstFollower := followTheCarriedPostgreSQL(t, database, company)
	carriedpostgresql.WaitForABaseBackup(t, company.Destination)

	following := database.Elsewhere(t)
	followingCopy := walstream.LiveDatabase{DataPath: following.DataPath + "-live", CarriedMajor: 17}
	followingService := theLiveCopyServiceOf(t, following, followingCopy)
	buildTheLiveCopy(t, followingCopy, company)
	if errorValue := followingService.start(); errorValue != nil {
		t.Fatal(errorValue)
	}
	stopTheFirstFollower()
	first.Stop(t)

	second := database.Elsewhere(t)
	secondCopy := walstream.LiveDatabase{DataPath: second.DataPath + "-live", CarriedMajor: 17}
	buildTheLiveCopy(t, secondCopy, company)
	if errorValue := promoteTheLiveCopy(context.Background(), secondCopy, theLiveCopyServiceOf(t, second, secondCopy), kept, second.DataPath); errorValue != nil {
		t.Fatal(errorValue)
	}
	secondHolds := second.Start(t)
	stopTheSecondFollower := followTheCarriedPostgreSQL(t, second, company)
	secondHolds.Execute(t, "INSERT INTO minutes (body) VALUES ('acknowledged by the second holder on its own timeline')")
	stopTheSecondFollower()
	secondHolds.Stop(t)

	if errorValue := promoteTheLiveCopy(context.Background(), followingCopy, followingService, kept, following.DataPath); errorValue != nil {
		t.Fatal(errorValue)
	}
	promoted := following.Start(t)
	answered := promoted.Query(t, "SELECT body FROM minutes ORDER BY id")
	if answered != "kept by the first holder\nacknowledged by the second holder on its own timeline" {
		t.Fatalf("the copy that followed since the first holder was promoted holding %q, so it dropped what the second holder acknowledged", answered)
	}
}

func followTheCarriedPostgreSQL(t *testing.T, database carriedpostgresql.Database, company carriedpostgresql.Company) func() {
	t.Helper()
	following, stop := context.WithCancel(context.Background())
	followed := make(chan error, 1)
	go func() { followed <- database.Follower(company).Run(following) }()
	stopped := sync.OnceFunc(func() {
		stop()
		<-followed
	})
	t.Cleanup(stopped)
	return stopped
}
