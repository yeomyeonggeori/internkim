package walstream

import (
	"context"
	"errors"
	"fmt"
	"os"
	"strings"

	"github.com/yeomyeonggeori/internkim/internal/box"
	"github.com/yeomyeonggeori/internkim/internal/linesocket"
	"github.com/yeomyeonggeori/internkim/internal/runtime/blueclaw"
)

const (
	keepsUpRequest      = "keeps up"
	keepsUpAnswer       = "it does"
	notFollowingAnswer  = "not following"
	answerReasonDivider = ": "
)

func ServeTheLogProgress(ctx context.Context, socketPath string, mode os.FileMode, progress *box.LogProgress) error {
	return linesocket.Serve(ctx, socketPath, mode, func(_ context.Context, request string) string {
		if request != keepsUpRequest {
			return fmt.Sprintf("refused: send %q and a newline", keepsUpRequest)
		}
		return answerTo(progress.KeepsUp())
	})
}

func answerTo(keepsUp error) string {
	switch {
	case keepsUp == nil:
		return keepsUpAnswer
	case errors.Is(keepsUp, box.ErrLogNotFollowed):
		return notFollowingAnswer + answerReasonDivider + keepsUp.Error()
	}
	return "behind" + answerReasonDivider + keepsUp.Error()
}

func TheLogKeepsUp(ctx context.Context, layout blueclaw.CompanyHostLayout) error {
	asked := askWhetherTheLogKeepsUp(ctx, layout.WALProgressSocketPath())
	isNotFollowed := linesocket.NobodyListens(asked) || errors.Is(asked, box.ErrLogNotFollowed)
	if !isNotFollowed || databaseCouldCommit(ctx, layout) {
		return asked
	}
	return nil
}

func askWhetherTheLogKeepsUp(ctx context.Context, socketPath string) error {
	answer, errorValue := linesocket.Ask(ctx, socketPath, keepsUpRequest)
	if errorValue != nil {
		return fmt.Errorf("asking the WAL follower at %s whether the store keeps up with the database: %w", socketPath, errorValue)
	}
	if answer == keepsUpAnswer {
		return nil
	}
	if word, reason, _ := strings.Cut(answer, answerReasonDivider); word == notFollowingAnswer {
		return fmt.Errorf("the WAL follower at %s: %w (%s)", socketPath, box.ErrLogNotFollowed, reason)
	}
	return fmt.Errorf("the WAL follower at %s answered: %s", socketPath, answer)
}
