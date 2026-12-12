package walstream

import (
	"errors"
	"slices"
	"testing"

	"github.com/jackc/pglogrepl"
)

func TestALiveCopyCatchesUpFromWhereItStands(t *testing.T) {
	names := []PieceName{
		{Timeline: 1, Start: 0x100, End: 0x200},
		{Timeline: 1, Start: 0x200, End: 0x300},
		{Timeline: 1, Start: 0x300, End: 0x400},
	}
	stretch := timelineStretch{Timeline: 1, From: 0x250, To: endless}
	pieces, errorValue := piecesAfter(names, stretch)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	if len(pieces) != 2 || pieces[0].Start != 0x200 || pieces[1].End != 0x400 {
		t.Fatalf("a copy standing at 0x250 takes %v, want the piece it stands in and the one after", pieces)
	}
}

func TestALiveCopyThatIsCaughtUpTakesNothing(t *testing.T) {
	names := []PieceName{{Timeline: 1, Start: 0x100, End: 0x200}}
	pieces, errorValue := piecesAfter(names, timelineStretch{Timeline: 1, From: 0x200, To: endless})
	if errorValue != nil || len(pieces) != 0 {
		t.Fatalf("a copy at the end of the kept WAL takes %v (%v), want nothing", pieces, errorValue)
	}
}

func TestWALAStoppedHolderKeptAfterTheTakerBranchedIsReplayedByNobody(t *testing.T) {
	branchedAt := PieceName{Timeline: 1, Start: 0x200, End: 0x300}.End
	names := []PieceName{
		{Timeline: 1, Start: 0x200, End: 0x300},
		{Timeline: 1, Start: 0x300, End: 0x380},
		{Timeline: 2, Start: 0x300, End: 0x400},
	}
	oldTimeline := timelineStretch{Timeline: 1, From: 0x200, To: branchedAt}

	replayed, errorValue := piecesCovering(names, oldTimeline)
	if errorValue != nil || len(replayed) != 1 || replayed[0].End != branchedAt {
		t.Fatalf("a taker replays %v (%v) of the timeline it branched from at %s, want only what came before", replayed, errorValue, branchedAt)
	}
	caughtUp, errorValue := piecesAfter(names, timelineStretch{Timeline: 1, From: 0x250, To: branchedAt})
	if errorValue != nil || len(caughtUp) != 1 || caughtUp[0].End != branchedAt {
		t.Fatalf("a live copy catches up with %v (%v) of the timeline that branched at %s, want only what came before", caughtUp, errorValue, branchedAt)
	}
	if _, errorValue := piecesAfter(names, timelineStretch{Timeline: 1, From: 0x380, To: branchedAt}); !errors.Is(errorValue, ErrLiveDatabaseBehind) {
		t.Fatalf("a live copy that replayed the stopped holder's late WAL past the branch was answered %v, want it rebuilt", errorValue)
	}
}

func TestATimelineATakerBranchedIsTakenFromTheStartOfTheSegmentItBranchedIn(t *testing.T) {
	branchedAt := pglogrepl.LSN(0x3872F70)
	stretches, errorValue := stretchesAlong([]TimelineSwitch{{Timeline: 1, EndsAt: branchedAt}}, BaseBackup{Timeline: 1}, 0x3800000, 2)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	names := []PieceName{
		{Timeline: 1, Start: 0x3800000, End: branchedAt},
		{Timeline: 2, Start: 0x3000000, End: 0x3800000},
		{Timeline: 2, Start: 0x3800000, End: 0x3900000},
	}
	taken := []PieceName{}
	for _, stretch := range stretches {
		pieces, errorValue := piecesAfter(names, stretch)
		if errorValue != nil {
			t.Fatal(errorValue)
		}
		taken = append(taken, pieces...)
	}
	if !slices.Equal(taken, names) {
		t.Fatalf("a copy at %s when the taker branched takes %v, want every piece of timeline 2 from the start of its segment, which PostgreSQL reads before the branch", stretches[0].From, taken)
	}
}

func TestATimelineIsWrittenOnlyUpToWhereItsTakerBranched(t *testing.T) {
	branchedAt := pglogrepl.LSN(0x3872F70)
	stretches, errorValue := stretchesAlong([]TimelineSwitch{{Timeline: 1, EndsAt: branchedAt}}, BaseBackup{Timeline: 1}, 0x3800000, 2)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	spanning := PieceName{Timeline: 1, Start: 0x3800000, End: 0x3880000}
	plan := replayPlan{}
	for _, stretch := range stretches {
		pieces, errorValue := piecesAfter([]PieceName{spanning}, stretch)
		if errorValue != nil {
			t.Fatal(errorValue)
		}
		plan.take(pieces, stretch)
	}

	written := plan.clipped(Piece{Timeline: 1, Start: spanning.Start, Bytes: make([]byte, spanning.End-spanning.Start)})
	if written.End() != branchedAt {
		t.Fatalf("the piece of timeline 1 that runs past the branch at %s is written to %s", branchedAt, written.End())
	}
	if reached := plan.reach(); reached != (Position{Timeline: 1, LSN: branchedAt}) {
		t.Fatalf("a copy given timeline 1 to its branch reaches %s, want the branch, from which the next catch-up takes timeline 2", reached)
	}
	newer := Piece{Timeline: 2, Start: 0x3800000, Bytes: make([]byte, 0x100000)}
	if plan.clipped(newer).End() != newer.End() {
		t.Fatal("the newest timeline, which has not ended, was cut short")
	}
}

func TestALiveCopyIsBehindWhenWhatItNeedsIsNoLongerKept(t *testing.T) {
	cases := map[string]struct {
		names   []PieceName
		stretch timelineStretch
	}{
		"pruned before it": {
			names:   []PieceName{{Timeline: 1, Start: 0x300, End: 0x400}},
			stretch: timelineStretch{Timeline: 1, From: 0x250, To: endless},
		},
		"a gap after it": {
			names:   []PieceName{{Timeline: 1, Start: 0x200, End: 0x300}, {Timeline: 1, Start: 0x380, End: 0x400}},
			stretch: timelineStretch{Timeline: 1, From: 0x250, To: endless},
		},
		"past where its timeline ended": {
			names:   []PieceName{{Timeline: 1, Start: 0x200, End: 0x300}},
			stretch: timelineStretch{Timeline: 1, From: 0x300, To: 0x280},
		},
		"short of where its timeline ended": {
			names:   []PieceName{{Timeline: 1, Start: 0x200, End: 0x300}},
			stretch: timelineStretch{Timeline: 1, From: 0x250, To: 0x380},
		},
	}
	for name, given := range cases {
		if _, errorValue := piecesAfter(given.names, given.stretch); !errors.Is(errorValue, ErrLiveDatabaseBehind) {
			t.Errorf("%s: %v, want the copy to be rebuilt", name, errorValue)
		}
	}
}
