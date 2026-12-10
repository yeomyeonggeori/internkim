package walstream

import (
	"errors"
	"testing"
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
