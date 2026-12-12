package carriedpostgresql

import (
	"bytes"
	"context"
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
	"github.com/yeomyeonggeori/internkim/internal/walstream"
)

const CompanyID = "00000000-0000-4000-8000-0000000000c1"

type Database struct {
	Layout   blueclaw.CompanyHostLayout
	DataPath string
	account  string
	group    string
}

func Find(t *testing.T) Database {
	t.Helper()
	target := runtime.GOOS + "-" + runtime.GOARCH
	layout := blueclaw.CompanyHostLayout{LibraryRoot: filepath.Join(repositoryRoot(t), carriedProgram(t).ArtifactPathFor(target))}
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
	database := Database{Layout: layout, account: current.Username, group: group.Name}
	return database.Elsewhere(t)
}

func repositoryRoot(t *testing.T) string {
	t.Helper()
	directoryPath, errorValue := os.Getwd()
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	for {
		if _, errorValue := os.Stat(filepath.Join(directoryPath, "go.mod")); errorValue == nil {
			return directoryPath
		}
		parent := filepath.Dir(directoryPath)
		if parent == directoryPath {
			t.Fatal("no go.mod above the test's directory")
		}
		directoryPath = parent
	}
}

func carriedProgram(t *testing.T) blueclaw.HostBuiltProgram {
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
func (database Database) Elsewhere(t *testing.T) Database {
	t.Helper()
	directoryPath, errorValue := os.MkdirTemp("/tmp", "carried-postgresql-")
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	t.Cleanup(func() { os.RemoveAll(directoryPath) })
	database.DataPath = filepath.Join(directoryPath, "data")
	database.Layout.DatabaseSocketDirectory = directoryPath
	return database
}

func (database Database) scriptAsThisTestsAccount() string {
	return strings.NewReplacer(
		blueclaw.CompanyHostDatabaseDataPath, database.DataPath,
		"'internkim root ", "'internkim "+database.account+" ",
		"unix_socket_group="+blueclaw.CompanyHostDatabaseUser, "unix_socket_group="+database.group,
	).Replace(blueclaw.CompanyHostDataServiceScriptFor(database.Layout))
}

func (database Database) DataService(arguments ...string) *exec.Cmd {
	return exec.Command("/bin/sh", append([]string{"-c", database.scriptAsThisTestsAccount(), blueclaw.CompanyHostDataServiceProgramName}, arguments...)...)
}

func (database Database) RunTheDataService(t *testing.T, arguments ...string) {
	t.Helper()
	if output, errorValue := database.DataService(arguments...).CombinedOutput(); errorValue != nil {
		t.Fatalf("data-service %s: %v\n%s", strings.Join(arguments, " "), errorValue, output)
	}
}

type Running struct {
	Database
	server *exec.Cmd
	Log    *bytes.Buffer
	ended  chan error
}

func (database Database) Start(t *testing.T) Running {
	t.Helper()
	running := database.started(t, database.DataService("postgres"))
	running.RunTheDataService(t, "postgres-ready")
	return running
}

func (database Database) StartTheLiveCopy(t *testing.T, liveDataPath string) Running {
	t.Helper()
	copied := database
	copied.Layout.DatabaseSocketDirectory = liveDataPath
	return copied.started(t, database.DataService("postgres-live"))
}

func (database Database) started(t *testing.T, server *exec.Cmd) Running {
	t.Helper()
	running := Running{Database: database, server: server, Log: &bytes.Buffer{}, ended: make(chan error, 1)}
	running.server.Stdout, running.server.Stderr = running.Log, running.Log
	if errorValue := running.server.Start(); errorValue != nil {
		t.Fatal(errorValue)
	}
	go func() { running.ended <- running.server.Wait() }()
	t.Cleanup(func() { running.Stop(t) })
	return running
}

func (running Running) Stop(t *testing.T) {
	t.Helper()
	if running.server.ProcessState != nil {
		return
	}
	running.server.Process.Signal(syscall.SIGINT)
	select {
	case <-running.ended:
	case <-time.After(30 * time.Second):
		running.server.Process.Kill()
		t.Fatalf("PostgreSQL did not stop:\n%s", running.Log)
	}
}

func (running Running) LosePower(t *testing.T) {
	t.Helper()
	if running.server.ProcessState != nil {
		return
	}
	running.server.Process.Kill()
	<-running.ended
}

func (running Running) Connect(t *testing.T) *pgconn.PgConn {
	t.Helper()
	connection, errorValue := pgconn.Connect(context.Background(), walstream.DatabaseConnection(running.Layout))
	if errorValue != nil {
		t.Fatalf("connecting to the carried PostgreSQL: %v\n%s", errorValue, running.Log)
	}
	t.Cleanup(func() { connection.Close(context.Background()) })
	return connection
}

func (running Running) Execute(t *testing.T, statements ...string) {
	t.Helper()
	connection := running.Connect(t)
	for _, statement := range statements {
		if _, errorValue := connection.Exec(context.Background(), statement).ReadAll(); errorValue != nil {
			t.Fatalf("%s: %v\n%s", statement, errorValue, running.Log)
		}
	}
}

func (running Running) Query(t *testing.T, statement string) string {
	t.Helper()
	results, errorValue := running.Connect(t).Exec(context.Background(), statement).ReadAll()
	if errorValue != nil {
		t.Fatalf("%s: %v\n%s", statement, errorValue, running.Log)
	}
	rows := []string{}
	for _, row := range results[0].Rows {
		rows = append(rows, string(row[0]))
	}
	return strings.Join(rows, "\n")
}

func (running Running) TryQuery(statement string) (string, bool) {
	connection, errorValue := pgconn.Connect(context.Background(), walstream.DatabaseConnection(running.Layout))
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

type Company struct {
	Destination        offsite.Destination
	Keyring            box.Keyring
	StateDirectoryPath string
}

func ACompanyStore(t *testing.T) Company {
	t.Helper()
	directory := t.TempDir()
	identity, errorValue := box.LoadOrCreateIdentity(filepath.Join(directory, "identity.json"))
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	keyring, errorValue := box.KeyringFor(identity, directory, CompanyID, identity.EncryptionPublicKey(), nil)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	sealingKey, _ := keyring.SealingKey()
	destination := offsite.Destination{Store: offsitetest.NewStore(t), CompanyID: CompanyID, SealingKey: sealingKey}
	return Company{Destination: destination, Keyring: keyring, StateDirectoryPath: directory}
}

func (database Database) Follower(company Company) walstream.Follower {
	pieces := walstream.NewPiecesSinceBaseBackup()
	return walstream.Follower{
		ReplicationConnection: walstream.ReplicationConnection(database.Layout),
		KeptFor: func(systemID string) walstream.Keeper {
			return walstream.KeptPieces{Destination: company.Destination, SystemID: systemID, Counted: pieces}
		},
		OnStreaming: func(ctx context.Context) error {
			if errorValue := walstream.RequireTheStandby(ctx, walstream.DatabaseConnection(database.Layout)); errorValue != nil {
				return errorValue
			}
			go walstream.KeepBaseBackups(ctx, walstream.ReplicationConnection(database.Layout), company.Destination, company.Keyring, "1:0.0.1", pieces)
			return nil
		},
	}
}

func WaitForABaseBackup(t *testing.T, destination offsite.Destination) {
	t.Helper()
	for range 300 {
		if _, errorValue := walstream.NewestBaseBackup(context.Background(), destination); errorValue == nil {
			return
		}
		time.Sleep(100 * time.Millisecond)
	}
	t.Fatal("the follower kept no base backup")
}
