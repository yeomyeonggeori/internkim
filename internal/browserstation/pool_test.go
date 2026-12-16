package browserstation

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"net"
	"slices"
	"strings"
	"sync"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/browser"
)

type stoppingRecord struct {
	mutex  sync.Mutex
	events []string
}

func (record *stoppingRecord) note(event string) {
	record.mutex.Lock()
	defer record.mutex.Unlock()
	record.events = append(record.events, event)
}

func (record *stoppingRecord) Run(_ context.Context, _ string, arguments []string, _ []string) ([]byte, error) {
	record.note(strings.Join([]string{arguments[len(arguments)-1], arguments[1]}, " "))
	return []byte(succeeded), nil
}

type recordedDeviceBrowser struct {
	record *stoppingRecord
	exited chan struct{}
	once   sync.Once
}

func (running *recordedDeviceBrowser) Exited() <-chan struct{} {
	return running.exited
}

func (running *recordedDeviceBrowser) Stop() {
	running.once.Do(func() {
		running.record.note("stop browser")
		close(running.exited)
	})
}

func TestStoppingThePoolClosesEveryRequestersSessionBeforeItStopsTheirBrowsers(t *testing.T) {
	record := &stoppingRecord{}
	launch := func(context.Context, browser.DeviceBrowserLaunch) (browser.RunningDeviceBrowser, error) {
		return &recordedDeviceBrowser{record: record, exited: make(chan struct{})}, nil
	}
	browsers := browser.NewDeviceBrowsers(browser.DeviceBrowserSettings{ExecutablePath: "moli", StateDirectory: t.TempDir(), FirstPort: unusedLocalPort(t), Launch: launch})
	pool := Pool{Browsers: browsers, AgentBrowserPath: "agent-browser", Runner: record}
	requesters := []string{"sample@example.com", "example@example.com"}
	for _, requester := range requesters {
		if _, errorValue := pool.RuntimeOf(context.Background(), requester); errorValue != nil {
			t.Fatal(errorValue)
		}
	}

	pool.Stop()

	closes := []string{}
	for _, requester := range requesters {
		closes = append(closes, "close "+sessionOf(requester))
	}
	slices.Sort(closes)
	stopped := slices.Clone(record.events)
	slices.Sort(stopped[:min(len(closes), len(stopped))])
	if !slices.Equal(stopped, append(closes, "stop browser", "stop browser")) {
		t.Fatalf("stopping the pool did %q", record.events)
	}
	if running := browsers.Running(); len(running) != 0 {
		t.Fatalf("browsers still running after the pool stopped: %+v", running)
	}
}

func TestTheStopBoundCoversAbandoningClosingSessionsAndStoppingBrowsers(t *testing.T) {
	if needed := longestAbandon + longestSessionClose + browser.LongestDeviceBrowserStop; needed > LongestStop {
		t.Fatalf("stopping can take %v, more than the %v the desktop app waits", needed, LongestStop)
	}
}

func sessionOf(requester string) string {
	digest := sha256.Sum256([]byte(requester))
	return "internkim-device-" + hex.EncodeToString(digest[:8])
}

func unusedLocalPort(t *testing.T) int {
	t.Helper()
	listener, errorValue := net.Listen("tcp", "127.0.0.1:0")
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	defer listener.Close()
	return listener.Addr().(*net.TCPAddr).Port
}
