package walstream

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

	"github.com/yeomyeonggeori/internkim/internal/runtime/blueclaw"
)

const (
	barrierRequest   = "keep"
	barrierKept      = "kept"
	barrierWaitLimit = time.Minute
)

func (barrier *Barrier) Serve(ctx context.Context, socketPath string, mode os.FileMode) error {
	if errorValue := os.Remove(socketPath); errorValue != nil && !errors.Is(errorValue, os.ErrNotExist) {
		return errorValue
	}
	listener, errorValue := net.Listen("unix", socketPath)
	if errorValue != nil {
		return fmt.Errorf("opening the WAL's barrier at %s: %w", socketPath, errorValue)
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
			return fmt.Errorf("answering the WAL's barrier: %w", errorValue)
		}
		go barrier.answer(ctx, connection)
	}
}

func (barrier *Barrier) answer(ctx context.Context, connection net.Conn) {
	defer connection.Close()
	request, errorValue := bufio.NewReader(connection).ReadString('\n')
	if errorValue != nil || strings.TrimSpace(request) != barrierRequest {
		fmt.Fprintf(connection, "refused: send %q and a newline\n", barrierRequest)
		return
	}
	waiting, cancel := context.WithTimeout(ctx, barrierWaitLimit)
	defer cancel()
	if errorValue := barrier.Wait(waiting); errorValue != nil {
		fmt.Fprintf(connection, "failed: %v\n", errorValue)
		return
	}
	fmt.Fprintln(connection, barrierKept)
}

func KeepWhatTheDatabaseWrote(ctx context.Context, layout blueclaw.CompanyHostLayout) error {
	asked := askToKeep(ctx, layout.WALBarrierSocketPath())
	if !nobodyListens(asked) || databaseCouldCommit(ctx, layout) {
		return asked
	}
	return nil
}

func askToKeep(ctx context.Context, socketPath string) error {
	var dialer net.Dialer
	connection, errorValue := dialer.DialContext(ctx, "unix", socketPath)
	if errorValue != nil {
		return fmt.Errorf("asking the WAL follower at %s to keep what the database wrote: %w", socketPath, errorValue)
	}
	defer connection.Close()
	if deadline, hasDeadline := ctx.Deadline(); hasDeadline {
		connection.SetDeadline(deadline)
	}
	if _, errorValue := fmt.Fprintln(connection, barrierRequest); errorValue != nil {
		return fmt.Errorf("asking the WAL follower at %s to keep what the database wrote: %w", socketPath, errorValue)
	}
	answer, errorValue := bufio.NewReader(connection).ReadString('\n')
	if errorValue != nil {
		return fmt.Errorf("waiting for the WAL follower at %s to keep what the database wrote: %w", socketPath, errorValue)
	}
	if strings.TrimSpace(answer) != barrierKept {
		return fmt.Errorf("the WAL follower at %s did not keep what the database wrote: %s", socketPath, strings.TrimSpace(answer))
	}
	return nil
}

func nobodyListens(dialed error) bool {
	return errors.Is(dialed, syscall.ENOENT) || errors.Is(dialed, syscall.ECONNREFUSED)
}
