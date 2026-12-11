package box

import (
	"context"
	"log"
	"sync"
	"time"
)

const (
	soonestAsk      = 100 * time.Millisecond
	askingOften     = 2 * time.Second
	longestWait     = 30 * time.Second
	afterAFailedAsk = 10 * time.Second
)

const (
	LeaseTaken        = "taken"
	LeaseUnbounded    = "unbounded"
	LeaseHolderWrites = "holder_writes"
	LeaseNotReady     = "not_ready"
	LeaseNotAFollower = "not_a_follower"
)

type LeaseClaim struct {
	Outcome              string `json:"outcome"`
	Epoch                *int64 `json:"epoch"`
	LapsesInMilliseconds *int64 `json:"lapsesInMilliseconds"`
}

type HolderWatch struct {
	mutex   sync.Mutex
	stop    context.CancelFunc
	stopped chan struct{}
}

func (watch *HolderWatch) start(ctx context.Context, ask func(context.Context) (LeaseClaim, error), taken func()) {
	watch.mutex.Lock()
	defer watch.mutex.Unlock()
	if watch.stop != nil {
		return
	}
	watching, stop := context.WithCancel(ctx)
	stopped := make(chan struct{})
	watch.stop, watch.stopped = stop, stopped
	go func() {
		defer close(stopped)
		watchUntilTaken(watching, ask, taken)
	}()
}

func (watch *HolderWatch) end() {
	watch.mutex.Lock()
	stop, stopped := watch.stop, watch.stopped
	watch.stop, watch.stopped = nil, nil
	watch.mutex.Unlock()
	if stop == nil {
		return
	}
	stop()
	<-stopped
}

func watchUntilTaken(ctx context.Context, ask func(context.Context) (LeaseClaim, error), taken func()) {
	for {
		claim, errorValue := ask(ctx)
		if errorValue == nil && claim.Outcome == LeaseTaken {
			log.Printf("the company's holder stopped writing, so this box took the company")
			taken()
			return
		}
		wait := untilTheNextAsk(claim, errorValue)
		if errorValue != nil && ctx.Err() == nil {
			log.Printf("asking whether this box may take the company: %v; asking again in %s", errorValue, wait)
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(wait):
		}
	}
}

func untilTheNextAsk(claim LeaseClaim, errorValue error) time.Duration {
	if errorValue != nil {
		return afterAFailedAsk
	}
	switch claim.Outcome {
	case LeaseNotAFollower:
		return longestWait
	case LeaseHolderWrites:
		return untilTheLapse(claim, askingOften)
	default:
		return min(askingOften, untilTheLapse(claim, askingOften))
	}
}

func untilTheLapse(claim LeaseClaim, otherwise time.Duration) time.Duration {
	if claim.LapsesInMilliseconds == nil {
		return otherwise
	}
	return min(max(time.Duration(*claim.LapsesInMilliseconds)*time.Millisecond, soonestAsk), longestWait)
}
