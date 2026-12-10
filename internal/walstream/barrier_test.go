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

	"github.com/jackc/pglogrepl"

	"github.com/yeomyeonggeori/internkim/internal/runtime/blueclaw"
)

const answeredWithin = 5 * time.Second

func TestTheBarrierAnswersOnceTheWALReceivedBeforeItWasAskedIsKept(t *testing.T) {
	barrier := NewBarrier()
	barrier.follow(0x1000000)
	barrier.receive(0x1000400)
	answered := make(chan error, 1)
	go func() { answered <- barrier.Wait(context.Background()) }()

	select {
	case errorValue := <-answered:
		t.Fatalf("the barrier answered %v while WAL it had received was not kept", errorValue)
	case <-time.After(50 * time.Millisecond):
	}
	barrier.receive(0x1000800)
	barrier.keep(0x1000400)

	select {
	case errorValue := <-answered:
		if errorValue != nil {
			t.Fatalf("the barrier answered %v once what it was asked about was kept", errorValue)
		}
	case <-time.After(answeredWithin):
		t.Fatal("the barrier waited for WAL received after it was asked")
	}
}

func TestTheBarrierAnswersAtOnceWhenEverythingReceivedIsKept(t *testing.T) {
	barrier := NewBarrier()
	barrier.follow(0x1000000)
	asked, cancel := context.WithTimeout(context.Background(), answeredWithin)
	defer cancel()

	if errorValue := barrier.Wait(asked); errorValue != nil {
		t.Fatalf("an idle follower's barrier answered %v, so an idle holder could never write its heartbeat", errorValue)
	}
}

func TestTheBarrierRefusesWhileNoWALIsFollowedAndSaysWhyFollowingEnded(t *testing.T) {
	barrier := NewBarrier()
	if errorValue := barrier.Wait(context.Background()); !errors.Is(errorValue, errNotFollowing) {
		t.Fatalf("a barrier that never followed answered %v", errorValue)
	}
	barrier.follow(pglogrepl.LSN(0x1000000))
	barrier.receive(0x1000400)
	answered := make(chan error, 1)
	go func() { answered <- barrier.Wait(context.Background()) }()
	time.Sleep(50 * time.Millisecond)

	barrier.end(errors.New("the store refused the WAL piece"))

	select {
	case errorValue := <-answered:
		if !errors.Is(errorValue, errNotFollowing) || !strings.Contains(errorValue.Error(), "refused the WAL piece") {
			t.Fatalf("a waiter on a follower that stopped was answered %v", errorValue)
		}
	case <-time.After(answeredWithin):
		t.Fatal("a waiter on a follower that stopped was never answered")
	}
}

func TestAHeartbeatAsksTheFollowerOverItsSocket(t *testing.T) {
	layout := aLayoutWithNoDatabase(t)
	barrier := NewBarrier()
	serveTheBarrier(t, barrier, layout)
	barrier.follow(0x1000000)

	if errorValue := keepWithin(layout); errorValue != nil {
		t.Fatalf("an idle follower answered %v", errorValue)
	}
	barrier.end(errors.New("the store refused the WAL piece"))
	if errorValue := keepWithin(layout); errorValue == nil || !strings.Contains(errorValue.Error(), "refused the WAL piece") {
		t.Fatalf("a follower that stopped answered %v", errorValue)
	}
}

func TestNothingNeedsKeepingWhileNeitherTheFollowerNorTheDatabaseRuns(t *testing.T) {
	layout := aLayoutWithNoDatabase(t)

	if errorValue := keepWithin(layout); errorValue != nil {
		t.Fatalf("a box restoring the company, with no database running, was answered %v, so it could not hold the lease while it restores", errorValue)
	}
}

func TestADatabaseThatAnswersWithNoFollowerHasWrittenWhatTheStoreLacks(t *testing.T) {
	layout := aLayoutWithNoDatabase(t)
	listener, errorValue := net.Listen("unix", filepath.Join(layout.DatabaseSocketDirectory, ".s.PGSQL."+layout.DatabasePort()))
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	defer listener.Close()
	go func() {
		for {
			connection, errorValue := listener.Accept()
			if errorValue != nil {
				return
			}
			connection.Close()
		}
	}()

	if errorValue := keepWithin(layout); errorValue == nil {
		t.Fatal("a box whose database answers and whose WAL follower does not was told nothing needs keeping, so it would write its heartbeat while shipping nothing")
	}
}

func aLayoutWithNoDatabase(t *testing.T) blueclaw.CompanyHostLayout {
	t.Helper()
	root, errorValue := os.MkdirTemp("", "wal")
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	t.Cleanup(func() { os.RemoveAll(root) })
	layout := blueclaw.CompanyHostLayout{RunPath: filepath.Join(root, "run", "internkim"), DatabaseSocketDirectory: filepath.Join(root, "database")}
	for _, directoryPath := range []string{filepath.Dir(layout.WALBarrierSocketPath()), layout.DatabaseSocketDirectory} {
		if errorValue := os.MkdirAll(directoryPath, 0o700); errorValue != nil {
			t.Fatal(errorValue)
		}
	}
	return layout
}

func serveTheBarrier(t *testing.T, barrier *Barrier, layout blueclaw.CompanyHostLayout) {
	t.Helper()
	serving, stop := context.WithCancel(context.Background())
	stopped := make(chan error, 1)
	go func() { stopped <- barrier.Serve(serving, layout.WALBarrierSocketPath(), 0o600) }()
	t.Cleanup(func() {
		stop()
		<-stopped
	})
	for range 200 {
		if _, errorValue := os.Stat(layout.WALBarrierSocketPath()); errorValue == nil {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatalf("the barrier never opened its socket at %s", layout.WALBarrierSocketPath())
}

func keepWithin(layout blueclaw.CompanyHostLayout) error {
	asking, cancel := context.WithTimeout(context.Background(), answeredWithin)
	defer cancel()
	return KeepWhatTheDatabaseWrote(asking, layout)
}
