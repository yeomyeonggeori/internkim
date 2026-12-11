package walstream

import (
	"context"
	"errors"
	"net"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/box"
	"github.com/yeomyeonggeori/internkim/internal/linesocket/linesockettest"
	"github.com/yeomyeonggeori/internkim/internal/runtime/blueclaw"
)

const answeredWithin = 5 * time.Second

func TestAHeartbeatAsksTheFollowerOverItsSocketWhetherTheLogKeepsUp(t *testing.T) {
	layout := aLayoutWithNoDatabase(t)
	progress := &box.LogProgress{}
	serveTheProgress(t, progress, layout)
	progress.Follows(0x1000000)

	if errorValue := askWithin(layout); errorValue != nil {
		t.Fatalf("an idle follower answered %v", errorValue)
	}
	progress.StartsKeeping()
	progress.FailedToKeep(0x1000400, errors.New("the store refused the WAL piece"))
	if errorValue := askWithin(layout); errorValue == nil || !strings.Contains(errorValue.Error(), "refused the WAL piece") {
		t.Fatalf("a follower whose last piece was refused answered %v", errorValue)
	}
}

func TestNothingNeedsKeepingWhileTheFollowerWaitsForADatabaseThatIsDown(t *testing.T) {
	layout := aLayoutWithNoDatabase(t)
	progress := &box.LogProgress{}
	serveTheProgress(t, progress, layout)
	progress.Follows(0x1000000)
	progress.StopsFollowing(errors.New("the company database ended the WAL stream"))

	if errorValue := askWithin(layout); errorValue != nil {
		t.Fatalf("a box whose database is down and whose follower waits for it was answered %v, so a database restart stops a healthy holder", errorValue)
	}
}

func TestNothingNeedsKeepingWhileNeitherTheFollowerNorTheDatabaseRuns(t *testing.T) {
	layout := aLayoutWithNoDatabase(t)

	if errorValue := askWithin(layout); errorValue != nil {
		t.Fatalf("a box restoring the company, with no database running, was answered %v, so it could not hold the lease while it restores", errorValue)
	}
}

func TestADatabaseThatAnswersWithNoFollowerHasWrittenWhatTheStoreLacks(t *testing.T) {
	layout := aLayoutWithNoDatabase(t)
	answeringDatabase(t, layout)

	if errorValue := askWithin(layout); errorValue == nil {
		t.Fatal("a box whose database answers and whose WAL follower does not was told nothing needs keeping, so it would write its heartbeat while shipping nothing")
	}
	progress := &box.LogProgress{}
	serveTheProgress(t, progress, layout)
	if errorValue := askWithin(layout); !errors.Is(errorValue, box.ErrLogNotFollowed) {
		t.Fatalf("a box whose database answers and whose WAL follower follows nothing was answered %v", errorValue)
	}
}

func answeringDatabase(t *testing.T, layout blueclaw.CompanyHostLayout) {
	t.Helper()
	listener, errorValue := net.Listen("unix", filepath.Join(layout.DatabaseSocketDirectory, ".s.PGSQL."+layout.DatabasePort()))
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	t.Cleanup(func() { listener.Close() })
	go func() {
		for {
			connection, errorValue := listener.Accept()
			if errorValue != nil {
				return
			}
			connection.Close()
		}
	}()
}

func aLayoutWithNoDatabase(t *testing.T) blueclaw.CompanyHostLayout {
	t.Helper()
	root, errorValue := os.MkdirTemp("", "wal")
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	t.Cleanup(func() { os.RemoveAll(root) })
	layout := blueclaw.CompanyHostLayout{RunPath: filepath.Join(root, "run", "internkim"), DatabaseSocketDirectory: filepath.Join(root, "database")}
	for _, directoryPath := range []string{filepath.Dir(layout.WALProgressSocketPath()), layout.DatabaseSocketDirectory} {
		if errorValue := os.MkdirAll(directoryPath, 0o700); errorValue != nil {
			t.Fatal(errorValue)
		}
	}
	return layout
}

func serveTheProgress(t *testing.T, progress *box.LogProgress, layout blueclaw.CompanyHostLayout) {
	t.Helper()
	serving, stop := context.WithCancel(context.Background())
	stopped := make(chan error, 1)
	go func() { stopped <- ServeTheLogProgress(serving, layout.WALProgressSocketPath(), 0o600, progress) }()
	t.Cleanup(func() {
		stop()
		<-stopped
	})
	if errorValue := linesockettest.Listening(layout.WALProgressSocketPath()); errorValue != nil {
		t.Fatalf("the follower never listened on its socket: %v", errorValue)
	}
}

func askWithin(layout blueclaw.CompanyHostLayout) error {
	asking, cancel := context.WithTimeout(context.Background(), answeredWithin)
	defer cancel()
	return TheLogKeepsUp(asking, layout)
}
