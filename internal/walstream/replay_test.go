package walstream

import (
	"encoding/binary"
	"os"
	"path/filepath"
	"testing"

	"github.com/jackc/pglogrepl"
)

func TestARecordThatCrossesPagesEndsPastEveryPageHeaderItSpans(t *testing.T) {
	start := pglogrepl.LSN(0x3000000 + longPageHeaderBytes)
	end := endOfARecord(start, 20000)
	wanted := pglogrepl.LSN(0x3000000 + 2*walPageBytes + shortPageHeaderBytes + (20000 - (walPageBytes - longPageHeaderBytes) - (walPageBytes - shortPageHeaderBytes)))
	if end != wanted {
		t.Fatalf("a 20000-byte record at %s ends at %s, want %s", start, end, wanted)
	}
	if within := endOfARecord(0x3000100, 64); within != 0x3000140 {
		t.Fatalf("a 64-byte record at 0/3000100 ends at %s, want 0/3000140", within)
	}
}

func TestACopyHasReplayedWhatItWasGivenOnlyWhenNoWholeRecordWaitsPastIt(t *testing.T) {
	live := LiveDatabase{DataPath: t.TempDir()}
	aSegmentWithARecordAt(t, live, 1, 0x3000100, 64)
	answering := Replay{Answers: true, Position: 0x3000100}
	cases := []struct {
		name    string
		replay  Replay
		through pglogrepl.LSN
		wanted  bool
	}{
		{"it takes no connections", Replay{}, 0x3000100, false},
		{"it reached what it was given", answering, 0x3000100, true},
		{"a whole record waits past it", answering, 0x3000140, false},
		{"only the start of a record was kept", answering, 0x3000120, true},
		{"zeros lie where it was given WAL", Replay{Answers: true, Position: 0x3000200}, 0x3000300, false},
	}
	for _, given := range cases {
		isReplayed, errorValue := live.HasReplayed(given.replay, Position{Timeline: 1, LSN: given.through})
		if errorValue != nil || isReplayed != given.wanted {
			t.Errorf("%s: replayed %v (%v), want %v", given.name, isReplayed, errorValue, given.wanted)
		}
	}
}

func TestACopyReadsASegmentFromTheTimelineItsHistoryGivesThatSegment(t *testing.T) {
	live := LiveDatabase{DataPath: t.TempDir()}
	aSegmentWithARecordAt(t, live, 1, 0x3000100, 64)
	aSegmentWithARecordAt(t, live, 2, 0x4000100, 64)
	if errorValue := os.WriteFile(filepath.Join(live.DataPath, walDirectoryName, "00000002.history"), []byte("1\t0/3800000\tno recovery target specified\n"), 0o600); errorValue != nil {
		t.Fatal(errorValue)
	}
	isReplayed, errorValue := live.HasReplayed(Replay{Answers: true, Position: 0x3000100}, Position{Timeline: 2, LSN: 0x4000200})
	if errorValue != nil || isReplayed {
		t.Fatalf("a copy at 0/3000100 on timeline 1 with a whole record there was counted as replayed: %v", errorValue)
	}
	if path, _ := live.segmentPostgreSQLReads(0x4000100, 2); filepath.Base(path) != "000000020000000000000004" {
		t.Fatalf("segment 4 is read from %s, want timeline 2", path)
	}
	if path, _ := live.segmentPostgreSQLReads(0x2000100, 2); path != "" {
		t.Fatalf("segment 2 is read from %s, and no timeline its history names keeps it", path)
	}
}

func aSegmentWithARecordAt(t *testing.T, live LiveDatabase, timeline int32, position pglogrepl.LSN, length uint32) {
	t.Helper()
	walPath := filepath.Join(live.DataPath, walDirectoryName)
	if errorValue := os.MkdirAll(walPath, 0o700); errorValue != nil {
		t.Fatal(errorValue)
	}
	contents := make([]byte, walSegmentBytes)
	binary.LittleEndian.PutUint32(contents[position%walSegmentBytes:], length)
	if errorValue := os.WriteFile(filepath.Join(walPath, segmentFileName(timeline, position)), contents, 0o600); errorValue != nil {
		t.Fatal(errorValue)
	}
}
