package walstream

import (
	"context"
	"fmt"
	"os"

	"github.com/yeomyeonggeori/internkim/internal/box"
	"github.com/yeomyeonggeori/internkim/internal/linesocket"
	"github.com/yeomyeonggeori/internkim/internal/runtime/blueclaw"
)

const (
	keepsUpRequest = "keeps up"
	keepsUpAnswer  = "it does"
)

func ServeTheLogProgress(ctx context.Context, socketPath string, mode os.FileMode, progress *box.LogProgress) error {
	return linesocket.Serve(ctx, socketPath, mode, func(_ context.Context, request string) string {
		if request != keepsUpRequest {
			return fmt.Sprintf("refused: send %q and a newline", keepsUpRequest)
		}
		if errorValue := progress.KeepsUp(); errorValue != nil {
			return errorValue.Error()
		}
		return keepsUpAnswer
	})
}

func TheLogKeepsUp(ctx context.Context, layout blueclaw.CompanyHostLayout) error {
	asked := askWhetherTheLogKeepsUp(ctx, layout.WALProgressSocketPath())
	if !linesocket.NobodyListens(asked) || databaseCouldCommit(ctx, layout) {
		return asked
	}
	return nil
}

func askWhetherTheLogKeepsUp(ctx context.Context, socketPath string) error {
	answer, errorValue := linesocket.Ask(ctx, socketPath, keepsUpRequest)
	if errorValue != nil {
		return fmt.Errorf("asking the WAL follower at %s whether the store keeps up with the database: %w", socketPath, errorValue)
	}
	if answer != keepsUpAnswer {
		return fmt.Errorf("the WAL follower at %s answered: %s", socketPath, answer)
	}
	return nil
}
