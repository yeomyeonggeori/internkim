package linesockettest

import (
	"os"
	"path/filepath"
	"syscall"
	"testing"
)

func TestASocketBoundAndNotYetListeningIsNotListening(t *testing.T) {
	socketPath, descriptor := aBoundSocket(t)

	if _, errorValue := os.Stat(socketPath); errorValue != nil {
		t.Fatalf("a bound socket has no file yet, so this test shows nothing: %v", errorValue)
	}
	if errorValue := Listening(socketPath); errorValue == nil {
		t.Fatal("a socket whose file exists and that does not listen yet was taken as listening, so a test asks it and is refused")
	}
	if errorValue := syscall.Listen(descriptor, 1); errorValue != nil {
		t.Fatal(errorValue)
	}
	if errorValue := Listening(socketPath); errorValue != nil {
		t.Fatalf("a socket that listens was not taken as listening: %v", errorValue)
	}
}

func aBoundSocket(t *testing.T) (string, int) {
	t.Helper()
	directoryPath, errorValue := os.MkdirTemp("", "line")
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	t.Cleanup(func() { os.RemoveAll(directoryPath) })
	socketPath := filepath.Join(directoryPath, "bound.sock")
	descriptor, errorValue := syscall.Socket(syscall.AF_UNIX, syscall.SOCK_STREAM, 0)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	t.Cleanup(func() { syscall.Close(descriptor) })
	if errorValue := syscall.Bind(descriptor, &syscall.SockaddrUnix{Name: socketPath}); errorValue != nil {
		t.Fatal(errorValue)
	}
	return socketPath, descriptor
}
