package walstream

import (
	"context"
	"encoding/json"
	"slices"
	"testing"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/offsite"
	"github.com/yeomyeonggeori/internkim/internal/offsite/offsitetest"
)

const prunedSystemID = "7400000000000000001"

type keptBaseBackup struct {
	takenAt  string
	timeline int32
	start    string
}

func aStoreKeeping(t *testing.T, backups []keptBaseBackup, pieces []PieceName) offsite.Destination {
	t.Helper()
	destination := offsite.Destination{Store: offsitetest.NewStore(t), CompanyID: keptCompanyID}
	for _, kept := range backups {
		takenAt, errorValue := time.Parse(baseBackupTimeLayout, kept.takenAt)
		if errorValue != nil {
			t.Fatal(errorValue)
		}
		name := baseBackupNamePrefix + kept.takenAt + baseBackupNameSuffix
		document, errorValue := json.Marshal(BaseBackup{Version: baseBackupVersion, Name: name, CreatedAt: takenAt, SystemID: prunedSystemID, Timeline: kept.timeline, Start: kept.start})
		if errorValue != nil {
			t.Fatal(errorValue)
		}
		if errorValue := destination.Store.Put(context.Background(), baseBackupPath(destination, name), document); errorValue != nil {
			t.Fatal(errorValue)
		}
	}
	keptPieces := KeptPieces{Destination: destination, SystemID: prunedSystemID}
	for _, piece := range pieces {
		if errorValue := destination.Store.Put(context.Background(), keptPieces.pathOf(piece.String()), []byte("sealed")); errorValue != nil {
			t.Fatal(errorValue)
		}
	}
	return destination
}

func piecesLeftAfterPruning(t *testing.T, destination offsite.Destination, now string) []PieceName {
	t.Helper()
	at, errorValue := time.Parse(baseBackupTimeLayout, now)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	if errorValue := PruneBehindBaseBackups(context.Background(), destination, at); errorValue != nil {
		t.Fatal(errorValue)
	}
	left, errorValue := KeptPieces{Destination: destination, SystemID: prunedSystemID}.Names(context.Background())
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	return left
}

func TestPruningKeepsTheWALANewerBaseBackupOnAnOlderTimelineNeeds(t *testing.T) {
	beforeEveryKeptBackup := PieceName{Timeline: 1, Start: 0x45FF0000, End: 0x46000000}
	neededByTheTimelineOneBackup := []PieceName{
		{Timeline: 1, Start: 0x46000000, End: 0x46400000},
		{Timeline: 1, Start: 0x46400000, End: 0x4682E000},
	}
	neededByTheTimelineTwoBackup := PieceName{Timeline: 2, Start: 0x619FA000, End: 0x61A00000}
	destination := aStoreKeeping(t, []keptBaseBackup{
		{takenAt: "20261204T030000Z", timeline: 1, start: "0/20000028"},
		{takenAt: "20261204T055550Z", timeline: 2, start: "0/61000028"},
		{takenAt: "20261204T070034Z", timeline: 1, start: "0/46000028"},
	}, append([]PieceName{beforeEveryKeptBackup, neededByTheTimelineTwoBackup}, neededByTheTimelineOneBackup...))

	left := piecesLeftAfterPruning(t, destination, "20261204T070100Z")

	for _, needed := range append([]PieceName{neededByTheTimelineTwoBackup}, neededByTheTimelineOneBackup...) {
		if !slices.Contains(left, needed) {
			t.Errorf("pruning removed %v, which a kept base backup needs; left %v", needed, left)
		}
	}
	if slices.Contains(left, beforeEveryKeptBackup) {
		t.Errorf("pruning kept %v, which no kept base backup needs", beforeEveryKeptBackup)
	}
}

func TestPruningStillRemovesOlderTimelineWALNoKeptBaseBackupNeeds(t *testing.T) {
	behindTheNewerTimeline := []PieceName{
		{Timeline: 1, Start: 0x20000000, End: 0x20800000},
		{Timeline: 1, Start: 0x20800000, End: 0x21000000},
	}
	neededByTheKeptBackups := PieceName{Timeline: 2, Start: 0x30000000, End: 0x30800000}
	destination := aStoreKeeping(t, []keptBaseBackup{
		{takenAt: "20261204T010000Z", timeline: 1, start: "0/20000028"},
		{takenAt: "20261204T030000Z", timeline: 2, start: "0/30000028"},
		{takenAt: "20261204T050000Z", timeline: 2, start: "0/40000028"},
	}, append([]PieceName{neededByTheKeptBackups}, behindTheNewerTimeline...))

	left := piecesLeftAfterPruning(t, destination, "20261204T070000Z")

	for _, stale := range behindTheNewerTimeline {
		if slices.Contains(left, stale) {
			t.Errorf("pruning kept %v, which no kept base backup needs; left %v", stale, left)
		}
	}
	if !slices.Contains(left, neededByTheKeptBackups) {
		t.Errorf("pruning removed %v, which the kept base backups need", neededByTheKeptBackups)
	}
}
