package linesockettest

import (
	"fmt"
	"net"
	"time"
)

const (
	listeningWithin = 2 * time.Second
	askedAgainAfter = 10 * time.Millisecond
)

func Listening(socketPath string) error {
	deadline := time.Now().Add(listeningWithin)
	for {
		connection, errorValue := net.Dial("unix", socketPath)
		if errorValue == nil {
			return connection.Close()
		}
		if time.Now().After(deadline) {
			return fmt.Errorf("nothing listened at %s within %s: %w", socketPath, listeningWithin, errorValue)
		}
		time.Sleep(askedAgainAfter)
	}
}
