package box

import (
	"errors"
	"fmt"
	"sync"
	"time"
)

var ErrLogNotFollowed = errors.New("nothing follows the company database's WAL")

type LogProgress struct {
	Now func() time.Time

	mutex             sync.Mutex
	isFollowing       bool
	stopped           error
	keepingSince      time.Time
	lastFailure       error
	failedPieceEndsAt uint64
}

func (progress *LogProgress) Follows(from uint64) {
	if progress == nil {
		return
	}
	progress.mutex.Lock()
	defer progress.mutex.Unlock()
	progress.isFollowing, progress.stopped = true, nil
	if from >= progress.failedPieceEndsAt {
		progress.lastFailure = nil
	}
}

func (progress *LogProgress) StopsFollowing(reason error) {
	if progress == nil {
		return
	}
	progress.mutex.Lock()
	defer progress.mutex.Unlock()
	progress.isFollowing, progress.stopped, progress.keepingSince = false, reason, time.Time{}
}

func (progress *LogProgress) StartsKeeping() {
	if progress == nil {
		return
	}
	progress.mutex.Lock()
	defer progress.mutex.Unlock()
	progress.keepingSince = progress.now()
}

func (progress *LogProgress) HasKept() {
	progress.finishesKeeping(0, nil)
}

func (progress *LogProgress) FailedToKeep(pieceEndsAt uint64, reason error) {
	progress.finishesKeeping(pieceEndsAt, reason)
}

func (progress *LogProgress) finishesKeeping(failedPieceEndsAt uint64, failure error) {
	if progress == nil {
		return
	}
	progress.mutex.Lock()
	defer progress.mutex.Unlock()
	progress.keepingSince, progress.lastFailure, progress.failedPieceEndsAt = time.Time{}, failure, failedPieceEndsAt
}

func (progress *LogProgress) KeepsUp() error {
	progress.mutex.Lock()
	defer progress.mutex.Unlock()
	switch {
	case !progress.isFollowing && progress.stopped != nil:
		return fmt.Errorf("%w: %w", ErrLogNotFollowed, progress.stopped)
	case !progress.isFollowing:
		return ErrLogNotFollowed
	case progress.lastFailure != nil:
		return fmt.Errorf("the store did not keep the last piece of WAL: %w", progress.lastFailure)
	case !progress.keepingSince.IsZero() && progress.now().Sub(progress.keepingSince) > SlowestKeepThatCounts:
		return fmt.Errorf("a piece of WAL has gone to the store for %s, longer than %s", progress.now().Sub(progress.keepingSince).Round(100*time.Millisecond), SlowestKeepThatCounts)
	}
	return nil
}

func (progress *LogProgress) now() time.Time {
	if progress.Now == nil {
		return time.Now()
	}
	return progress.Now()
}
