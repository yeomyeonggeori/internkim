package walstream

import (
	"context"
	"fmt"

	"github.com/yeomyeonggeori/internkim/internal/box"
)

const liveCopyName = "the live copy of the company database"

func planTheCatchUp(ctx context.Context, kept KeptPieces, keyring box.Keyring, from Position, through Position) (replayPlan, error) {
	names, errorValue := kept.Names(ctx)
	if errorValue != nil {
		return replayPlan{}, fmt.Errorf("listing the company's kept WAL: %w", errorValue)
	}
	newest := from.Timeline
	for _, name := range names {
		newest = max(newest, name.Timeline)
	}
	stretches, histories, errorValue := stretchesFrom(ctx, kept, keyring, BaseBackup{Name: liveCopyName, Timeline: from.Timeline}, from.LSN, newest)
	if errorValue != nil {
		return replayPlan{}, fmt.Errorf("%w: %v", ErrLiveDatabaseBehind, errorValue)
	}
	plan := replayPlan{Histories: histories}
	for _, stretch := range stretches {
		pieces, errorValue := piecesAfter(names, stretch)
		if errorValue != nil {
			return replayPlan{}, errorValue
		}
		plan.Pieces = append(plan.Pieces, pieces...)
	}
	if through.IsZero() || through == from {
		return plan, nil
	}
	plan.Pieces, errorValue = endingAt(plan.Pieces, through)
	return plan, errorValue
}

func piecesAfter(names []PieceName, stretch timelineStretch) ([]PieceName, error) {
	if stretch.From > stretch.To {
		return nil, fmt.Errorf("%w: it reaches %s on timeline %d, past where that timeline ends at %s", ErrLiveDatabaseBehind, stretch.From, stretch.Timeline, stretch.To)
	}
	later := []PieceName{}
	for _, name := range names {
		if name.Timeline == stretch.Timeline && name.End > stretch.From && name.Start < stretch.To {
			later = append(later, name)
		}
	}
	if len(later) == 0 {
		if stretch.To == endless || stretch.From == stretch.To {
			return nil, nil
		}
		return nil, fmt.Errorf("%w: the company keeps no WAL on timeline %d from %s", ErrLiveDatabaseBehind, stretch.Timeline, stretch.From)
	}
	if later[0].Start > stretch.From {
		return nil, fmt.Errorf("%w: it reaches %s on timeline %d, and the company's kept WAL there now begins at %s", ErrLiveDatabaseBehind, stretch.From, stretch.Timeline, later[0].Start)
	}
	for index := 1; index < len(later); index++ {
		if later[index].Start != later[index-1].End {
			return nil, fmt.Errorf("%w: the company's kept WAL on timeline %d has a gap between %s and %s", ErrLiveDatabaseBehind, stretch.Timeline, later[index-1].End, later[index].Start)
		}
	}
	if stretch.To != endless && later[len(later)-1].End < stretch.To {
		return nil, fmt.Errorf("%w: the company's kept WAL on timeline %d stops at %s, before the timeline ends at %s", ErrLiveDatabaseBehind, stretch.Timeline, later[len(later)-1].End, stretch.To)
	}
	return later, nil
}

func (plan replayPlan) reachedFrom(from Position) Position {
	if len(plan.Pieces) == 0 {
		return from
	}
	last := plan.Pieces[len(plan.Pieces)-1]
	return Position{Timeline: last.Timeline, LSN: last.End}
}
