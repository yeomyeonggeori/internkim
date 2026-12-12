package walstream

import (
	"context"
	"errors"
	"fmt"
	"math"

	"github.com/jackc/pglogrepl"

	"github.com/yeomyeonggeori/internkim/internal/box"
)

type replayPlan struct {
	Pieces       []PieceName
	Histories    []TimelineHistory
	TimelineEnds map[int32]pglogrepl.LSN
}

func (plan *replayPlan) take(pieces []PieceName, stretch timelineStretch) {
	plan.Pieces = append(plan.Pieces, pieces...)
	if stretch.To == endless {
		return
	}
	if plan.TimelineEnds == nil {
		plan.TimelineEnds = map[int32]pglogrepl.LSN{}
	}
	plan.TimelineEnds[stretch.Timeline] = stretch.To
}

func (plan replayPlan) clipped(piece Piece) Piece {
	end, isEnded := plan.TimelineEnds[piece.Timeline]
	if !isEnded || piece.End() <= end {
		return piece
	}
	return Piece{Timeline: piece.Timeline, Start: piece.Start, Bytes: piece.Bytes[:max(end, piece.Start)-piece.Start]}
}

func (plan replayPlan) reach() Position {
	last := plan.Pieces[len(plan.Pieces)-1]
	end := last.End
	if timelineEnd, isEnded := plan.TimelineEnds[last.Timeline]; isEnded {
		end = min(end, timelineEnd)
	}
	return Position{Timeline: last.Timeline, LSN: end}
}

const endless = pglogrepl.LSN(math.MaxUint64)

var errANewerBaseBackupIsNeeded = errors.New("the company no longer keeps the start of the WAL segment the base backup begins in, so a newer base backup is needed")

func requireTheWALFrom(names []PieceName, backup BaseBackup) error {
	first, errorValue := backup.FirstWALNeeded()
	if errorValue != nil {
		return errorValue
	}
	for _, name := range names {
		if name.Timeline != backup.Timeline || name.End <= first {
			continue
		}
		if name.Start > first {
			return fmt.Errorf("%w: %s needs WAL from %s and the kept WAL on timeline %d begins at %s", errANewerBaseBackupIsNeeded, backup.Name, first, backup.Timeline, name.Start)
		}
		return nil
	}
	return fmt.Errorf("%w: %s needs WAL from %s and none is kept on timeline %d", errANewerBaseBackupIsNeeded, backup.Name, first, backup.Timeline)
}

func consistentReach(stretch timelineStretch, backupEnd pglogrepl.LSN) pglogrepl.LSN {
	if stretch.To == endless {
		return backupEnd
	}
	return max(backupEnd, stretch.To)
}

type timelineStretch struct {
	Timeline int32
	From     pglogrepl.LSN
	To       pglogrepl.LSN
}

func planTheReplay(ctx context.Context, kept KeptPieces, backup BaseBackup, keyring box.Keyring) (replayPlan, error) {
	start, errorValue := backup.FirstWALNeeded()
	if errorValue != nil {
		return replayPlan{}, errorValue
	}
	end, errorValue := backup.EndLSN()
	if errorValue != nil {
		return replayPlan{}, fmt.Errorf("the base backup %s names no end: %w", backup.Name, errorValue)
	}
	names, errorValue := kept.Names(ctx)
	if errorValue != nil {
		return replayPlan{}, fmt.Errorf("listing the company's kept WAL: %w", errorValue)
	}
	if errorValue := requireTheWALFrom(names, backup); errorValue != nil {
		return replayPlan{}, errorValue
	}
	newest := backup.Timeline
	for _, name := range names {
		newest = max(newest, name.Timeline)
	}
	stretches, histories, errorValue := stretchesFrom(ctx, kept, keyring, backup, start, newest)
	if errorValue != nil {
		return replayPlan{}, errorValue
	}
	if backup.Timeline > 1 {
		standsOn, errorValue := kept.ReadHistory(ctx, backup.Timeline, keyring)
		if errorValue != nil {
			return replayPlan{}, errorValue
		}
		histories = append(histories, standsOn)
	}
	plan := replayPlan{Histories: histories}
	for index, stretch := range stretches {
		covered, errorValue := piecesCovering(names, stretch)
		if errorValue != nil {
			return replayPlan{}, errorValue
		}
		reach := stretch.To
		if index == 0 {
			reach = consistentReach(stretch, end)
		}
		if reach != endless && covered[len(covered)-1].End < reach {
			return replayPlan{}, fmt.Errorf("the company's kept WAL on timeline %d stops at %s, before %s; the database cannot be rebuilt past it", stretch.Timeline, covered[len(covered)-1].End, reach)
		}
		plan.take(covered, stretch)
	}
	return plan, nil
}

func stretchesFrom(ctx context.Context, kept KeptPieces, keyring box.Keyring, backup BaseBackup, start pglogrepl.LSN, newest int32) ([]timelineStretch, []TimelineHistory, error) {
	if newest == backup.Timeline {
		return []timelineStretch{{Timeline: newest, From: start, To: endless}}, nil, nil
	}
	newestHistory, errorValue := kept.ReadHistory(ctx, newest, keyring)
	if errorValue != nil {
		return nil, nil, errorValue
	}
	ancestors, errorValue := newestHistory.Ancestors()
	if errorValue != nil {
		return nil, nil, errorValue
	}
	stretches, errorValue := stretchesAlong(ancestors, backup, start, newest)
	if errorValue != nil {
		return nil, nil, errorValue
	}
	histories := []TimelineHistory{newestHistory}
	for _, stretch := range stretches[1 : len(stretches)-1] {
		history, errorValue := kept.ReadHistory(ctx, stretch.Timeline, keyring)
		if errorValue != nil {
			return nil, nil, errorValue
		}
		histories = append(histories, history)
	}
	return stretches, histories, nil
}

func stretchesAlong(ancestors []TimelineSwitch, backup BaseBackup, start pglogrepl.LSN, newest int32) ([]timelineStretch, error) {
	stretches := []timelineStretch{}
	from := start
	for _, ancestor := range ancestors {
		if ancestor.Timeline < backup.Timeline {
			continue
		}
		stretches = append(stretches, timelineStretch{Timeline: ancestor.Timeline, From: from, To: ancestor.EndsAt})
		from = segmentStartOf(ancestor.EndsAt)
	}
	stretches = append(stretches, timelineStretch{Timeline: newest, From: from, To: endless})
	if stretches[0].Timeline != backup.Timeline {
		return nil, fmt.Errorf("timeline %d, the newest the company keeps WAL on, did not branch from timeline %d of the base backup %s", newest, backup.Timeline, backup.Name)
	}
	return stretches, nil
}

func piecesCovering(names []PieceName, stretch timelineStretch) ([]PieceName, error) {
	covered := []PieceName{}
	for _, name := range names {
		if name.Timeline == stretch.Timeline && name.End > stretch.From && name.Start < stretch.To {
			covered = append(covered, name)
		}
	}
	if len(covered) == 0 || covered[0].Start > stretch.From {
		return nil, fmt.Errorf("the company keeps no WAL on timeline %d from %s, so the database cannot be rebuilt", stretch.Timeline, stretch.From)
	}
	for index := 1; index < len(covered); index++ {
		if covered[index].Start != covered[index-1].End {
			return nil, fmt.Errorf("the company's kept WAL on timeline %d has a gap between %s and %s; the database cannot be rebuilt past it", stretch.Timeline, covered[index-1].End, covered[index].Start)
		}
	}
	return covered, nil
}
