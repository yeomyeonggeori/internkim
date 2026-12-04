package walstream

import (
	"context"
	"strings"
	"testing"

	"github.com/jackc/pglogrepl"
)

const followedSystemID = "7400000000000000001"

func TestADatabaseOnAnOlderTimelineThanTheKeptWALRefusesToServe(t *testing.T) {
	kept := &keptPieceNames{}
	kept.keepRun(2, 0x619FA000, 3)
	staleDatabase := pglogrepl.IdentifySystemResult{SystemID: followedSystemID, Timeline: 1, XLogPos: 0x47000000}

	start, errorValue := Follower{}.startingPoint(context.Background(), nil, staleDatabase, kept.pieces(t))

	if errorValue == nil {
		t.Fatalf("a timeline 1 database started streaming from %s while the company keeps WAL on timeline 2", start)
	}
	for _, named := range []string{"timeline 2", "timeline 1"} {
		if !strings.Contains(errorValue.Error(), named) {
			t.Errorf("the refusal %q does not name %s", errorValue, named)
		}
	}
}

func TestAFollowerResumesWhereTheKeptWALOnItsOwnTimelineEnds(t *testing.T) {
	kept := &keptPieceNames{}
	end := kept.keepRun(1, 0x1000000, 3)
	database := pglogrepl.IdentifySystemResult{SystemID: followedSystemID, Timeline: 1, XLogPos: end + 0x1000}

	start, errorValue := Follower{}.startingPoint(context.Background(), nil, database, kept.pieces(t))

	if errorValue != nil || start != end {
		t.Errorf("a timeline 1 database started at %s, want %s: %v", start, end, errorValue)
	}
}

func TestAFollowerOnTheNewestKeptTimelineResumesThere(t *testing.T) {
	kept := &keptPieceNames{}
	firstTimelineEnd := kept.keepRun(1, 0x1000000, 3)
	secondTimelineEnd := kept.keepRun(2, firstTimelineEnd-0x80, 3)
	database := pglogrepl.IdentifySystemResult{SystemID: followedSystemID, Timeline: 2, XLogPos: secondTimelineEnd + 0x1000}

	start, errorValue := Follower{}.startingPoint(context.Background(), nil, database, kept.pieces(t))

	if errorValue != nil || start != secondTimelineEnd {
		t.Errorf("a timeline 2 database started at %s, want %s: %v", start, secondTimelineEnd, errorValue)
	}
}
