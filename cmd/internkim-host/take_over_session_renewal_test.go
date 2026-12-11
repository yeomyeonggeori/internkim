package main

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/box"
)

type sessionsAsked struct {
	mutex        sync.Mutex
	asked        int
	acknowledged []int64
	lease        *box.Lease
}

func (sessions *sessionsAsked) ask(_ context.Context, acknowledged *int64) (box.Session, error) {
	sessions.mutex.Lock()
	defer sessions.mutex.Unlock()
	sessions.asked++
	if acknowledged != nil {
		sessions.acknowledged = append(sessions.acknowledged, *acknowledged)
	}
	return box.Session{
		Role:    box.RoleService,
		Session: box.HostSession{AccessToken: fmt.Sprintf("session-%d", sessions.asked), ExpiresAt: time.Now().Add(time.Hour).Unix()},
		Lease:   sessions.lease,
	}, nil
}

func (sessions *sessionsAsked) acknowledgments() []int64 {
	sessions.mutex.Lock()
	defer sessions.mutex.Unlock()
	return append([]int64(nil), sessions.acknowledged...)
}

type heartbeatsWritten struct {
	mutex  sync.Mutex
	epochs []int64
}

func (written *heartbeatsWritten) write(_ context.Context, session box.Session) error {
	written.mutex.Lock()
	defer written.mutex.Unlock()
	written.epochs = append(written.epochs, session.Lease.Epoch)
	return nil
}

func (written *heartbeatsWritten) count() int {
	written.mutex.Lock()
	defer written.mutex.Unlock()
	return len(written.epochs)
}

func noHeartbeat(context.Context, box.Session) error { return nil }

func logKeepsUp(context.Context) error { return nil }

func restoring() bool { return true }

func heldSession(t *testing.T, path string) string {
	t.Helper()
	document, errorValue := os.ReadFile(path)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	return strings.TrimSpace(string(document))
}

func TestATakeOverThatOutlivesItsFirstSessionStartsTheCompanyWithOneAskedForAtTheEnd(t *testing.T) {
	directory := t.TempDir()
	hostKeyPath := filepath.Join(directory, "agent-key")
	if errorValue := os.WriteFile(hostKeyPath, []byte("the-session-the-backup-carried\n"), 0o640); errorValue != nil {
		t.Fatal(errorValue)
	}
	sessionPath := filepath.Join(directory, "backups", takeOverSessionFileName)
	if errorValue := keepTheTakeOverSession(sessionPath, "the-session-that-ran-out-while-restoring"); errorValue != nil {
		t.Fatal(errorValue)
	}
	sessions := &sessionsAsked{}
	session := takeOverSession{Path: sessionPath, Ask: sessions.ask, Heartbeat: &box.Heartbeat{LogKeepsUp: logKeepsUp, IsRestoring: restoring, Write: noHeartbeat}}

	errorValue := startingWithTheTakeOverSession(box.Places{CredentialPaths: []string{hostKeyPath}}, session.fresh)(exampleCompanyID)

	if errorValue != nil {
		t.Fatal(errorValue)
	}
	if held := heldSession(t, hostKeyPath); held != "session-1" {
		t.Fatalf("the services start with %q, a session the central plane refuses once the restore has run for an hour", held)
	}
	if held := heldSession(t, sessionPath); held != "session-1" {
		t.Fatalf("the take-over still reads the company's store with %q", held)
	}
}

func TestATakeOverReplacesTheSessionItWasHandedWhileItRestores(t *testing.T) {
	sessionPath := filepath.Join(t.TempDir(), takeOverSessionFileName)
	if errorValue := keepTheTakeOverSession(sessionPath, "the-session-the-box-handed-over"); errorValue != nil {
		t.Fatal(errorValue)
	}
	sessions := &sessionsAsked{}
	renewing, stop := context.WithCancel(context.Background())
	defer stop()

	go takeOverSession{Path: sessionPath, Ask: sessions.ask, Heartbeat: &box.Heartbeat{LogKeepsUp: logKeepsUp, IsRestoring: restoring, Write: noHeartbeat}}.keepFresh(renewing)

	deadline := time.Now().Add(5 * time.Second)
	for heldSession(t, sessionPath) != "session-1" {
		if time.Now().After(deadline) {
			t.Fatalf("the take-over kept reading the store with %q", heldSession(t, sessionPath))
		}
		time.Sleep(10 * time.Millisecond)
	}
}

func TestATakeOverKeepsTheLeaseItTookWhileItRestores(t *testing.T) {
	sessionPath := filepath.Join(t.TempDir(), takeOverSessionFileName)
	lease := &box.Lease{Epoch: 4, Transition: 9, IsBounded: true}
	sessions := &sessionsAsked{lease: lease}
	written := &heartbeatsWritten{}
	claim := box.Session{Role: box.RoleService, Lease: lease}
	session := takeOverSession{Path: sessionPath, Ask: sessions.ask, Heartbeat: &box.Heartbeat{LogKeepsUp: logKeepsUp, IsRestoring: restoring, Write: written.write}}
	renewing, stop := context.WithCancel(context.Background())
	defer stop()
	defer session.Heartbeat.Release()

	session.Heartbeat.Hold(renewing, claim, box.StandingHooks{})
	go session.keepFresh(renewing)

	deadline := time.Now().Add(5 * time.Second)
	for len(sessions.acknowledgments()) == 0 || written.count() == 0 {
		if time.Now().After(deadline) {
			t.Fatalf("while restoring the box acknowledged %v and wrote %d heartbeats, so a standby could never take the company if it died now", sessions.acknowledgments(), written.count())
		}
		time.Sleep(10 * time.Millisecond)
	}
	if acknowledged := sessions.acknowledgments()[0]; acknowledged != 9 {
		t.Fatalf("the box acknowledged transition %d, not the one it was handed", acknowledged)
	}
}

func TestATakeOverStartsNothingOnceAnotherBoxServes(t *testing.T) {
	sessionPath := filepath.Join(t.TempDir(), takeOverSessionFileName)
	standingBy := func(context.Context, *int64) (box.Session, error) {
		return box.Session{Role: box.RoleStandby, Session: box.HostSession{AccessToken: "a-standby-session", ExpiresAt: time.Now().Add(time.Hour).Unix()}}, nil
	}
	session := takeOverSession{Path: sessionPath, Ask: standingBy, Heartbeat: &box.Heartbeat{LogKeepsUp: logKeepsUp, IsRestoring: restoring, Write: noHeartbeat}}

	if _, errorValue := session.renew(context.Background()); errorValue == nil {
		t.Fatal("a box another box took the company from was handed a session to start the company with")
	}
}

func TestATakeOverRefusedAFreshSessionLeavesTheCredentialsAlone(t *testing.T) {
	hostKeyPath := filepath.Join(t.TempDir(), "agent-key")
	if errorValue := os.WriteFile(hostKeyPath, []byte("the-session-the-backup-carried\n"), 0o640); errorValue != nil {
		t.Fatal(errorValue)
	}
	refused := errors.New("no company holds this box any longer")

	errorValue := startingWithTheTakeOverSession(box.Places{CredentialPaths: []string{hostKeyPath}}, func() (string, error) {
		return "", refused
	})(exampleCompanyID)

	if !errors.Is(errorValue, refused) {
		t.Fatalf("answered %v", errorValue)
	}
	if held := heldSession(t, hostKeyPath); held != "the-session-the-backup-carried" {
		t.Fatalf("a refused session rewrote the credential to %q", held)
	}
}
