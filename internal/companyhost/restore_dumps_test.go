package companyhost

import (
	"errors"
	"io"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/hostbackup"
)

func TestADumpRestoreLetsTheDatabaseStopWaitingForItsFollowerBeforeItWritesAnything(t *testing.T) {
	machine := &recordedMachine{failures: map[string]error{"runuser": errors.New("the restore stops at its first statement")}}
	releasedAfter := -1
	request := RestoreRequest{ReleaseTheFollower: func() error {
		releasedAfter = len(machine.runs)
		return nil
	}}

	restoreTheDumps(linuxPlatform{}, hostbackup.Archive{}, machine, companyHostSettings{}, Connection{}, request, io.Discard)

	if releasedAfter < 0 {
		t.Fatal("a dump restore wrote into a database that may still wait for a WAL follower nothing runs, so its first commit never returns")
	}
	for index, run := range machine.runs {
		if run[0] == "runuser" && index < releasedAfter {
			t.Fatalf("a dump restore ran %v before the database stopped waiting for its follower", run)
		}
	}
	if releasedAfter == 0 {
		t.Fatal("a dump restore let go of the follower before it started the database it asks")
	}
}
