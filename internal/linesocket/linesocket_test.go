package linesocket

import (
	"context"
	"net"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestAnAnswerIsGivenToTheLineAsked(t *testing.T) {
	socketPath := servedSocket(t, func(_ context.Context, request string) string { return "heard " + request })

	answer, errorValue := Ask(context.Background(), socketPath, "keep")

	if errorValue != nil || answer != "heard keep" {
		t.Fatalf("asked %q and was answered %q: %v", "keep", answer, errorValue)
	}
}

func TestAnAnswerStopsWaitingOnceTheAskerHasGone(t *testing.T) {
	stopped := make(chan struct{})
	socketPath := servedSocket(t, func(ctx context.Context, _ string) string {
		<-ctx.Done()
		close(stopped)
		return "too late"
	})
	asking, cancel := context.WithTimeout(context.Background(), 100*time.Millisecond)
	defer cancel()

	Ask(asking, socketPath, "keep")

	select {
	case <-stopped:
	case <-time.After(5 * time.Second):
		t.Fatal("an answer kept waiting after the asker hung up, so a stalled answer holds a goroutine per question")
	}
}

func TestAnAskerThatSendsNothingIsLetGo(t *testing.T) {
	socketPath := servedSocket(t, func(context.Context, string) string { return "never asked" })
	connection, errorValue := net.Dial("unix", socketPath)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	defer connection.Close()
	connection.SetReadDeadline(time.Now().Add(requestWithin + 5*time.Second))

	if _, errorValue := connection.Read(make([]byte, 1)); errorValue == nil {
		t.Fatal("a connection that asked nothing was answered")
	}
}

func TestNobodyListensWhereNoSocketIsServed(t *testing.T) {
	directoryPath, errorValue := os.MkdirTemp("", "line")
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	defer os.RemoveAll(directoryPath)

	_, errorValue = Ask(context.Background(), filepath.Join(directoryPath, "absent.sock"), "keep")

	if !NobodyListens(errorValue) {
		t.Fatalf("asking a socket nobody serves failed with %v, which does not say nobody listens", errorValue)
	}
}

func servedSocket(t *testing.T, answer Answer) string {
	t.Helper()
	directoryPath, errorValue := os.MkdirTemp("", "line")
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	socketPath := filepath.Join(directoryPath, "answer.sock")
	serving, stop := context.WithCancel(context.Background())
	stopped := make(chan error, 1)
	go func() { stopped <- Serve(serving, socketPath, 0o600, answer) }()
	t.Cleanup(func() {
		stop()
		<-stopped
		os.RemoveAll(directoryPath)
	})
	for range 200 {
		if _, errorValue := os.Stat(socketPath); errorValue == nil {
			return socketPath
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatalf("nothing served %s", socketPath)
	return ""
}
