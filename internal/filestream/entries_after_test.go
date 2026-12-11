package filestream

import (
	"context"
	"fmt"
	"slices"
	"strings"
	"testing"
)

func sequencesOf(entries []Entry) []int64 {
	sequences := []int64{}
	for _, entry := range entries {
		sequences = append(sequences, entry.Sequence)
	}
	return sequences
}

func entriesAfter(t *testing.T, follower Follower, applied int64) []int64 {
	t.Helper()
	entries, errorValue := follower.Journal.EntriesAfter(context.Background(), follower.Keyring, applied)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	return sequencesOf(entries)
}

func TestABoxThatAppliedPartOfTheJournalIsGivenOnlyWhatCameAfter(t *testing.T) {
	kept := &keptObjects{objects: map[string][]byte{}}
	follower := aFollower(t, kept)
	state := startedWithItsFullEntryKept(t, follower)
	keepOneChange(t, state, 1)
	keepOneChange(t, state, 2)

	for applied, wanted := range map[int64][]int64{0: {1, 2, 3}, 2: {3}, 3: {}, 99: {1, 2, 3}} {
		if given := entriesAfter(t, follower, applied); !slices.Equal(given, wanted) {
			t.Errorf("a box that applied through %d is given %v, want %v", applied, given, wanted)
		}
	}
}

func TestABoxBehindANewerFullEntryStartsFromIt(t *testing.T) {
	kept := &keptObjects{objects: map[string][]byte{}}
	follower := aFollower(t, kept)
	state := startedWithItsFullEntryKept(t, follower)
	keepOneChange(t, state, 1)
	if errorValue := state.startFullEntry(context.Background()); errorValue != nil {
		t.Fatal(errorValue)
	}
	landTheFullEntry(t, state)
	keepOneChange(t, state, 2)

	if given := entriesAfter(t, follower, 2); !slices.Equal(given, []int64{3, 4}) {
		t.Fatalf("a box that applied through 2 is given %v, want the full entry 3 and the change after it", given)
	}
}

func TestAFollowingBoxStopsAtTheFirstEntryStillBeingKept(t *testing.T) {
	cases := []struct {
		entries []Entry
		applied int64
		wanted  []int64
	}{
		{entries: []Entry{{Sequence: 4}, {Sequence: 6}, {Sequence: 7}}, applied: 3, wanted: []int64{4}},
		{entries: []Entry{{Sequence: 5}, {Sequence: 6}}, applied: 3, wanted: []int64{}},
		{entries: []Entry{{Sequence: 9, IsFull: true}, {Sequence: 10}}, applied: 3, wanted: []int64{9, 10}},
		{entries: []Entry{{Sequence: 9, IsFull: true}, {Sequence: 11}}, applied: 0, wanted: []int64{9}},
	}
	for _, given := range cases {
		if followed := sequencesOf(UpToTheFirstGap(given.entries, given.applied)); !slices.Equal(followed, given.wanted) {
			t.Errorf("after %d, %v is followed as %v, want %v", given.applied, sequencesOf(given.entries), followed, given.wanted)
		}
	}
}

func TestABoxFollowingRoundAfterRoundReadsEachEntryOnce(t *testing.T) {
	kept := &keptObjects{objects: map[string][]byte{}}
	follower := aFollower(t, kept)
	state := startedWithItsFullEntryKept(t, follower)
	keepOneChange(t, state, 1)
	journal := follower.Journal
	journal.AlreadyRead = NewEntriesRead()
	for range 2 {
		if _, errorValue := journal.EntriesAfter(context.Background(), follower.Keyring, 1); errorValue != nil {
			t.Fatal(errorValue)
		}
	}
	keepOneChange(t, state, 2)
	kept.mutex.Lock()
	kept.entriesRead = 0
	kept.mutex.Unlock()

	given, errorValue := journal.EntriesAfter(context.Background(), follower.Keyring, 1)

	if errorValue != nil {
		t.Fatal(errorValue)
	}
	if !slices.Equal(sequencesOf(given), []int64{2, 3}) || kept.entriesRead != 1 {
		t.Fatalf("a third round was given %v after reading %d entries, want 2 and 3 after reading only the new one", sequencesOf(given), kept.entriesRead)
	}
}

func TestAHolderStartingOnAJournalWithAHoleKeepsTheWholeTreeAgain(t *testing.T) {
	kept := &keptObjects{objects: map[string][]byte{}}
	follower := aFollower(t, kept)
	state := startedWithItsFullEntryKept(t, follower)
	keepOneChange(t, state, 1)
	keepOneChange(t, state, 2)
	kept.mutex.Lock()
	for name := range kept.objects {
		if strings.HasSuffix(name, "/"+journalFolder+"/"+fmt.Sprintf(entryNameLayout, 2)) {
			delete(kept.objects, name)
		}
	}
	kept.mutex.Unlock()

	restarted, errorValue := follower.start(context.Background())

	if errorValue != nil {
		t.Fatal(errorValue)
	}
	if restarted.fullEntry == nil {
		t.Fatal("a holder started on a journal whose entry 2 never landed kept no new full entry, so every box following it stays stopped at 2")
	}
	landTheFullEntry(t, restarted)
}
