package box

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"slices"
	"sync"
	"testing"
	"time"
)

type machineStop struct {
	mutex      sync.Mutex
	steps      []string
	releasedAt []int64
}

func (stop *machineStop) note(step string) {
	stop.mutex.Lock()
	defer stop.mutex.Unlock()
	stop.steps = append(stop.steps, step)
}

func (stop *machineStop) plane(t *testing.T, isReleased bool) *httptest.Server {
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		if request.URL.Path != "/api/box/lease/released" {
			t.Errorf("the box asked %s", request.URL.Path)
			http.NotFound(writer, request)
			return
		}
		var asked struct {
			Epoch int64 `json:"epoch"`
		}
		if errorValue := json.NewDecoder(request.Body).Decode(&asked); errorValue != nil {
			t.Error(errorValue)
		}
		stop.note("release")
		stop.mutex.Lock()
		stop.releasedAt = append(stop.releasedAt, asked.Epoch)
		stop.mutex.Unlock()
		_ = json.NewEncoder(writer).Encode(map[string]bool{"isReleased": isReleased})
	}))
	t.Cleanup(server.Close)
	return server
}

func aStoppingHolder(t *testing.T, stop *machineStop, server *httptest.Server, isMachineStopping bool, logKeepsUpAfter int) (Daemon, Identity) {
	t.Helper()
	identity, errorValue := LoadOrCreateIdentity(filepath.Join(t.TempDir(), "identity.json"))
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	clock := time.Date(2026, 12, 29, 9, 0, 0, 0, time.UTC)
	asked := 0
	heartbeat := aHolder(Lease{Epoch: 7, Transition: 3}, &clock, func(context.Context, Session) error { return nil })
	heartbeat.LogKeepsUp = func(context.Context) error {
		asked++
		stop.note("log")
		if logKeepsUpAfter < 0 || asked <= logKeepsUpAfter {
			return errors.New("the store is behind the database")
		}
		return nil
	}
	return Daemon{
		Client:            Client{AppURL: server.URL},
		Heartbeat:         heartbeat,
		MachineIsStopping: func() bool { return isMachineStopping },
		KeepABaseBackup:   func(context.Context) error { stop.note("base backup"); return nil },
		Sleep:             func(context.Context, time.Duration) error { return nil },
	}, identity
}

func TestAHolderOnAStoppingMachineReleasesTheCompanyAfterItsBaseBackupOnceTheStoreHasKeptEverything(t *testing.T) {
	stop := &machineStop{}
	daemon, identity := aStoppingHolder(t, stop, stop.plane(t, true), true, 2)

	daemon.releaseTheCompanyIfTheMachineStops(identity)

	if want := []string{"base backup", "log", "log", "log", "release"}; !slices.Equal(stop.steps, want) {
		t.Fatalf("the holder went %v, want %v", stop.steps, want)
	}
	if !slices.Equal(stop.releasedAt, []int64{7}) {
		t.Fatalf("the holder released epochs %v, want the one it holds", stop.releasedAt)
	}
	if daemon.Heartbeat.HeldEpoch() != 0 {
		t.Fatal("the holder still beats for a company it released")
	}
}

func TestAHolderWhoseServiceIsRestartedOnARunningMachineKeepsTheCompany(t *testing.T) {
	stop := &machineStop{}
	daemon, identity := aStoppingHolder(t, stop, stop.plane(t, true), false, 0)

	daemon.releaseTheCompanyIfTheMachineStops(identity)

	if len(stop.steps) != 0 {
		t.Fatalf("a box restarted while the machine runs, as for an upgrade, went %v", stop.steps)
	}
}

func TestAHolderReleasesNothingWhileTheStoreHasNotKeptWhatTheDatabaseWrote(t *testing.T) {
	stop := &machineStop{}
	daemon, identity := aStoppingHolder(t, stop, stop.plane(t, true), true, -1)

	daemon.releaseTheCompanyIfTheMachineStops(identity)

	if slices.Contains(stop.steps, "release") {
		t.Fatal("the holder released the company before the store kept its last writes, so a follower would take a log missing them")
	}
}

func TestABoxThatHoldsNoCompanyHasNothingToRelease(t *testing.T) {
	stop := &machineStop{}
	daemon, identity := aStoppingHolder(t, stop, stop.plane(t, true), true, 0)
	daemon.Heartbeat.Release()

	daemon.releaseTheCompanyIfTheMachineStops(identity)

	if len(stop.steps) != 0 {
		t.Fatalf("a box holding no company went %v as its machine stopped", stop.steps)
	}
}
