package walstream

import (
	"bytes"
	"context"
	"errors"
	"os"
	"os/exec"
	"os/user"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgconn"

	"github.com/yeomyeonggeori/internkim/internal/box"
	"github.com/yeomyeonggeori/internkim/internal/offsite"
	"github.com/yeomyeonggeori/internkim/internal/offsite/offsitetest"
	"github.com/yeomyeonggeori/internkim/internal/runtime/blueclaw"
)

type carriedDatabase struct {
	layout   blueclaw.CompanyHostLayout
	account  string
	group    string
	dataPath string
}

func TestWhatTheFollowerKeptOfTheCarriedPostgreSQLIsRebuiltOnThisMachine(t *testing.T) {
	database := theCarriedPostgreSQL(t)
	destination, keyring := aCompanyStore(t)
	running := database.start(t)
	running.execute(t, "CREATE TABLE minutes (id serial PRIMARY KEY, body text NOT NULL)", "INSERT INTO minutes (body) VALUES ('첫 회의, before the base backup')")

	following, stopFollowing := context.WithCancel(context.Background())
	followed := make(chan error, 1)
	go func() { followed <- database.follower(destination, keyring).Run(following) }()
	waitForABaseBackup(t, destination)
	running.execute(t, "INSERT INTO minutes (body) VALUES ('두 번째 회의, only in the kept WAL')")
	stopFollowing()
	if errorValue := <-followed; !errors.Is(errorValue, context.Canceled) {
		t.Fatalf("the follower stopped with %v", errorValue)
	}
	running.stop(t)

	rebuilt := database.elsewhere(t)
	cache := offsite.ChunkCache{DirectoryPath: filepath.Join(t.TempDir(), "base-chunks")}
	if _, errorValue := RebuildDataDirectory(context.Background(), destination, keyring, cache, rebuilt.dataPath); errorValue != nil {
		t.Fatal(errorValue)
	}
	rebuilt.runTheDataService(t, "postgres-recover")
	restarted := rebuilt.start(t)
	answered := restarted.query(t, "SELECT body FROM minutes ORDER BY id")
	if required := restarted.query(t, "SHOW synchronous_standby_names"); required != StandbyName {
		t.Errorf("the rebuilt database commits without waiting for %q (it waits for %q), so it could acknowledge a commit before its WAL follower keeps it", StandbyName, required)
	}

	wanted := "첫 회의, before the base backup\n두 번째 회의, only in the kept WAL"
	if answered != wanted {
		t.Fatalf("the rebuilt database holds %q, want %q", answered, wanted)
	}
}

func theCarriedPostgreSQL(t *testing.T) carriedDatabase {
	t.Helper()
	target := runtime.GOOS + "-" + runtime.GOARCH
	libraryPath, errorValue := filepath.Abs(filepath.Join("..", "..", carriedDatabaseProgram(t).ArtifactPathFor(target)))
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	layout := blueclaw.CompanyHostLayout{LibraryRoot: libraryPath}
	if _, errorValue := os.Stat(layout.DatabaseProgram(blueclaw.DatabaseServerProgramName)); errorValue != nil {
		t.Skipf("the PostgreSQL this package carries for %s is not built here; tools/prepare-postgresql --target %s builds it", target, target)
	}
	current, errorValue := user.Current()
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	group, errorValue := user.LookupGroupId(current.Gid)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	database := carriedDatabase{layout: layout, account: current.Username, group: group.Name}
	return database.elsewhere(t)
}

func carriedDatabaseProgram(t *testing.T) blueclaw.HostBuiltProgram {
	t.Helper()
	for _, program := range blueclaw.HostProgramsBuiltFromSource() {
		if program.ProgramName == blueclaw.DatabaseServerProgramName {
			return program
		}
	}
	t.Fatal("the package carries no PostgreSQL")
	return blueclaw.HostBuiltProgram{}
}

// A Unix socket's path is at most 104 bytes on a Mac, and the test's own
// temporary directory there is most of that already.
func (database carriedDatabase) elsewhere(t *testing.T) carriedDatabase {
	t.Helper()
	directoryPath, errorValue := os.MkdirTemp("/tmp", "carried-postgresql-")
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	t.Cleanup(func() { os.RemoveAll(directoryPath) })
	database.dataPath = filepath.Join(directoryPath, "data")
	database.layout.DatabaseSocketDirectory = directoryPath
	return database
}

func (database carriedDatabase) scriptAsThisTestsAccount() string {
	return strings.NewReplacer(
		blueclaw.CompanyHostDatabaseDataPath, database.dataPath,
		"'internkim root ", "'internkim "+database.account+" ",
		"unix_socket_group="+blueclaw.CompanyHostDatabaseUser, "unix_socket_group="+database.group,
	).Replace(blueclaw.CompanyHostDataServiceScriptFor(database.layout))
}

func (database carriedDatabase) dataService(arguments ...string) *exec.Cmd {
	return exec.Command("/bin/sh", append([]string{"-c", database.scriptAsThisTestsAccount(), blueclaw.CompanyHostDataServiceProgramName}, arguments...)...)
}

func (database carriedDatabase) runTheDataService(t *testing.T, arguments ...string) {
	t.Helper()
	if output, errorValue := database.dataService(arguments...).CombinedOutput(); errorValue != nil {
		t.Fatalf("data-service %s: %v\n%s", strings.Join(arguments, " "), errorValue, output)
	}
}

type runningDatabase struct {
	carriedDatabase
	server *exec.Cmd
	log    *bytes.Buffer
	ended  chan error
}

func (database carriedDatabase) start(t *testing.T) runningDatabase {
	t.Helper()
	running := runningDatabase{carriedDatabase: database, server: database.dataService("postgres"), log: &bytes.Buffer{}, ended: make(chan error, 1)}
	running.server.Stdout, running.server.Stderr = running.log, running.log
	if errorValue := running.server.Start(); errorValue != nil {
		t.Fatal(errorValue)
	}
	go func() { running.ended <- running.server.Wait() }()
	t.Cleanup(func() { running.stop(t) })
	running.runTheDataService(t, "postgres-ready")
	return running
}

func (running runningDatabase) stop(t *testing.T) {
	t.Helper()
	if running.server.ProcessState != nil {
		return
	}
	running.server.Process.Signal(syscall.SIGINT)
	select {
	case <-running.ended:
	case <-time.After(30 * time.Second):
		running.server.Process.Kill()
		t.Fatalf("PostgreSQL did not stop:\n%s", running.log)
	}
}

func (running runningDatabase) connect(t *testing.T) *pgconn.PgConn {
	t.Helper()
	connection, errorValue := pgconn.Connect(context.Background(), DatabaseConnection(running.layout))
	if errorValue != nil {
		t.Fatalf("connecting to the carried PostgreSQL: %v\n%s", errorValue, running.log)
	}
	t.Cleanup(func() { connection.Close(context.Background()) })
	return connection
}

func (running runningDatabase) execute(t *testing.T, statements ...string) {
	t.Helper()
	connection := running.connect(t)
	for _, statement := range statements {
		if _, errorValue := connection.Exec(context.Background(), statement).ReadAll(); errorValue != nil {
			t.Fatalf("%s: %v\n%s", statement, errorValue, running.log)
		}
	}
}

func TestAFollowerOfTheCarriedPostgreSQLKeepsUpWhileItFollowsAndNotOnceItStops(t *testing.T) {
	database := theCarriedPostgreSQL(t)
	destination, keyring := aCompanyStore(t)
	running := database.start(t)
	running.execute(t, "CREATE TABLE minutes (id serial PRIMARY KEY, body text NOT NULL)")
	follower := database.follower(destination, keyring)
	follower.Progress = &box.LogProgress{}

	following, stopFollowing := context.WithCancel(context.Background())
	followed := make(chan error, 1)
	go func() { followed <- follower.Run(following) }()
	waitForABaseBackup(t, destination)
	running.execute(t, "INSERT INTO minutes (body) VALUES ('세 번째 회의, kept before the heartbeat')")
	if errorValue := follower.Progress.KeepsUp(); errorValue != nil {
		t.Fatalf("a follower streaming the carried PostgreSQL does not keep up: %v", errorValue)
	}
	stopFollowing()
	<-followed

	if errorValue := follower.Progress.KeepsUp(); !errors.Is(errorValue, box.ErrLogNotFollowed) {
		t.Fatalf("a follower that stopped keeps up by %v, so a heartbeat could vouch for WAL nobody keeps", errorValue)
	}
}

func (running runningDatabase) query(t *testing.T, statement string) string {
	t.Helper()
	results, errorValue := running.connect(t).Exec(context.Background(), statement).ReadAll()
	if errorValue != nil {
		t.Fatalf("%s: %v\n%s", statement, errorValue, running.log)
	}
	rows := []string{}
	for _, row := range results[0].Rows {
		rows = append(rows, string(row[0]))
	}
	return strings.Join(rows, "\n")
}

func (database carriedDatabase) follower(destination offsite.Destination, keyring box.Keyring) Follower {
	pieces := NewPiecesSinceBaseBackup()
	return Follower{
		ReplicationConnection: ReplicationConnection(database.layout),
		KeptFor: func(systemID string) Keeper {
			return KeptPieces{Destination: destination, SystemID: systemID, Counted: pieces}
		},
		OnStreaming: func(ctx context.Context) error {
			if errorValue := RequireTheStandby(ctx, DatabaseConnection(database.layout)); errorValue != nil {
				return errorValue
			}
			go KeepBaseBackups(ctx, ReplicationConnection(database.layout), destination, keyring, "1:0.0.1", pieces)
			return nil
		},
	}
}

func aCompanyStore(t *testing.T) (offsite.Destination, box.Keyring) {
	t.Helper()
	directory := t.TempDir()
	identity, errorValue := box.LoadOrCreateIdentity(filepath.Join(directory, "identity.json"))
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	keyring, errorValue := box.KeyringFor(identity, directory, keptCompanyID, identity.EncryptionPublicKey(), nil)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	sealingKey, _ := keyring.SealingKey()
	return offsite.Destination{Store: offsitetest.NewStore(t), CompanyID: keptCompanyID, SealingKey: sealingKey}, keyring
}

func waitForABaseBackup(t *testing.T, destination offsite.Destination) {
	t.Helper()
	for range 300 {
		if _, errorValue := NewestBaseBackup(context.Background(), destination); errorValue == nil {
			return
		}
		time.Sleep(100 * time.Millisecond)
	}
	t.Fatal("the follower kept no base backup")
}
