package linesocket

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"net"
	"os"
	"strings"
	"syscall"
	"time"
)

const requestWithin = 2 * time.Second

type Answer func(ctx context.Context, request string) string

func Serve(ctx context.Context, socketPath string, mode os.FileMode, answer Answer) error {
	if errorValue := os.Remove(socketPath); errorValue != nil && !errors.Is(errorValue, os.ErrNotExist) {
		return errorValue
	}
	listener, errorValue := net.Listen("unix", socketPath)
	if errorValue != nil {
		return fmt.Errorf("opening the socket at %s: %w", socketPath, errorValue)
	}
	if errorValue := os.Chmod(socketPath, mode); errorValue != nil {
		listener.Close()
		return errorValue
	}
	go func() {
		<-ctx.Done()
		listener.Close()
	}()
	for {
		connection, errorValue := listener.Accept()
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if errorValue != nil {
			return fmt.Errorf("answering on the socket at %s: %w", socketPath, errorValue)
		}
		go answerOne(ctx, connection, answer)
	}
}

func answerOne(ctx context.Context, connection net.Conn, answer Answer) {
	defer connection.Close()
	connection.SetReadDeadline(time.Now().Add(requestWithin))
	reader := bufio.NewReader(connection)
	request, errorValue := reader.ReadString('\n')
	if errorValue != nil {
		return
	}
	connection.SetReadDeadline(time.Time{})
	asked, stopAsking := whileTheAskerWaits(ctx, reader)
	defer stopAsking()
	fmt.Fprintln(connection, answer(asked, strings.TrimSpace(request)))
}

func whileTheAskerWaits(ctx context.Context, reader *bufio.Reader) (context.Context, context.CancelFunc) {
	asked, stopAsking := context.WithCancel(ctx)
	go func() {
		reader.ReadByte()
		stopAsking()
	}()
	return asked, stopAsking
}

func Ask(ctx context.Context, socketPath string, request string) (string, error) {
	var dialer net.Dialer
	connection, errorValue := dialer.DialContext(ctx, "unix", socketPath)
	if errorValue != nil {
		return "", errorValue
	}
	defer connection.Close()
	if deadline, hasDeadline := ctx.Deadline(); hasDeadline {
		connection.SetDeadline(deadline)
	}
	if _, errorValue := fmt.Fprintln(connection, request); errorValue != nil {
		return "", errorValue
	}
	answer, errorValue := bufio.NewReader(connection).ReadString('\n')
	if errorValue != nil {
		return "", errorValue
	}
	return strings.TrimSpace(answer), nil
}

func NobodyListens(asked error) bool {
	return errors.Is(asked, syscall.ENOENT) || errors.Is(asked, syscall.ECONNREFUSED)
}
