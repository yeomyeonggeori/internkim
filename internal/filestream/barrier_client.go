package filestream

import (
	"context"
	"fmt"

	"github.com/yeomyeonggeori/internkim/internal/linesocket"
)

func AskToKeep(ctx context.Context, socketPath string) error {
	answer, errorValue := linesocket.Ask(ctx, socketPath, barrierRequest)
	if errorValue != nil {
		return fmt.Errorf("asking the file journal at %s to keep what was just written: %w", socketPath, errorValue)
	}
	switch answer {
	case barrierKept, barrierUnjournaled:
		return nil
	}
	return fmt.Errorf("the file journal at %s did not keep what was just written: %s", socketPath, answer)
}
