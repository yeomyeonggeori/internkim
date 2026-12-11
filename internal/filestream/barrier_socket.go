package filestream

import (
	"context"
	"fmt"
	"log"
	"os"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/linesocket"
)

const (
	barrierRequest     = "wait"
	barrierKept        = "kept"
	barrierUnjournaled = "unjournaled"
	barrierWaitLimit   = 30 * time.Second
)

func (barrier *Barrier) Serve(ctx context.Context, socketPath string, mode os.FileMode) error {
	return linesocket.Serve(ctx, socketPath, mode, barrier.answer)
}

func (barrier *Barrier) answer(ctx context.Context, request string) string {
	if request != barrierRequest {
		return fmt.Sprintf("refused: send %q and a newline", barrierRequest)
	}
	if barrier.isUnjournaled {
		return barrierUnjournaled
	}
	waiting, cancel := context.WithTimeout(ctx, barrierWaitLimit)
	defer cancel()
	if errorValue := barrier.Wait(waiting); errorValue != nil {
		log.Printf("a writer asked for the company's files to be kept and they were not: %v", errorValue)
		return fmt.Sprintf("failed: %v", errorValue)
	}
	return barrierKept
}
