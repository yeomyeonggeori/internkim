package desktopstation

import (
	"context"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/browserstation"
	"github.com/yeomyeonggeori/internkim/internal/commandline"
)

const standInProgram = `#!/bin/sh
here="$(dirname "$0")"
printf '%s\n' "$*" >> "$here/asked"
printf '%s|%s|%s\n' "$AGENT_DESKTOP_SESSION" "$AGENT_DESKTOP_AGENT_ID" "$AGENT_DESKTOP_MACOS_HELPER_PATH" > "$here/environment"
case "$*" in
  "click @s1:e1") echo '{"ok":true,"command":"click","data":{"disposition":{"delivery":"delivered_verified"}}}' ;;
  "click @s1:e9") echo '{"ok":false,"command":"click","error":{"code":"STALE_REF"}}' ;;
  "launch Notes") echo '{"ok":true,"command":"launch","data":{"app":"Notes"}}' ;;
  "launch Hidden") echo '{"ok":true,"command":"launch","data":{"app":"Hidden"}}' ;;
  "snapshot --app Hidden"*) echo '{"ok":false,"command":"snapshot","error":{"code":"WINDOW_NOT_FOUND"}}' ;;
  "snapshot --app Slow"*) sleep 30 ;;
  "snapshot"*) echo '{"ok":true,"command":"snapshot","data":{"app":"Notes","snapshot_id":"s1","window":{"id":"w-7","title":"Notes"},"tree":{"role":"window","name":"Notes"}}}' ;;
  "type --help") echo 'Usage: agent-desktop type <REF> [TEXT]' ;;
  "type"*) echo '{"ok":false,"command":"type","error":{"code":"INVALID_ARGS"}}' ;;
  "wait"*) echo '{"ok":true,"command":"wait","data":{"found":true}}' ;;
  *) echo "nothing answers $*" >&2; exit 3 ;;
esac
`

type standIn struct {
	station   Station
	directory string
}

func standInDesktop(t *testing.T) standIn {
	t.Helper()
	directory := t.TempDir()
	path := filepath.Join(directory, Program)
	if errorValue := os.WriteFile(path, []byte(standInProgram), 0o700); errorValue != nil {
		t.Fatal(errorValue)
	}
	return standIn{station: Station{ProgramPath: path, Windows: &commandline.ObservedWindows{}}, directory: directory}
}

func (desktop standIn) act(ctx context.Context, commands ...[]string) browserstation.Answer {
	return desktop.station.Answer(ctx, browserstation.Request{Requester: "sample@example.com", Kind: commandline.KindAct, Commands: commands})
}

func (desktop standIn) read(t *testing.T, name string) []string {
	t.Helper()
	written, errorValue := os.ReadFile(filepath.Join(desktop.directory, name))
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	return strings.Split(strings.TrimSpace(string(written)), "\n")
}

func TestACallRunsItsLinesHereAndReadsTheWindowItsLastRefCameFrom(t *testing.T) {
	desktop := standInDesktop(t)

	desktop.act(context.Background(), []string{"snapshot", "--app", "Notes"})
	answer := desktop.act(context.Background(), []string{"click", "@s1:e1"}, []string{"click", "@s1:e1"})

	if answer.Refusal != "" || answer.Run.Failure != "" || len(answer.Run.Steps) != 2 || !strings.Contains(answer.Run.Screen, "snapshot s1 Notes w-7") {
		t.Fatalf("answered %+v", answer)
	}
	if asked := desktop.read(t, "asked"); !slices.Equal(asked, []string{"snapshot --app Notes --compact", "click @s1:e1", "click @s1:e1", "snapshot --window-id w-7 --compact"}) {
		t.Fatalf("the program was asked %q", asked)
	}
}

func TestALineThatFailsStopsTheLinesAfterIt(t *testing.T) {
	desktop := standInDesktop(t)

	answer := desktop.act(context.Background(), []string{"click", "@s1:e9"}, []string{"click", "@s1:e1"})

	if !strings.Contains(answer.Run.Failure, "STALE_REF") || len(desktop.read(t, "asked")) != 1 {
		t.Fatalf("answered %+v after %q", answer, desktop.read(t, "asked"))
	}
}

func TestALaunchWithoutAWindowYetIsReadOnceItsAppHasOne(t *testing.T) {
	desktop := standInDesktop(t)

	answer := desktop.act(context.Background(), []string{"launch", "Notes"})

	if asked := desktop.read(t, "asked"); !slices.Equal(asked, []string{"launch Notes", "wait --window  --timeout 10000 --app Notes", "snapshot --app Notes --compact"}) {
		t.Fatalf("the program was asked %q", asked)
	}
	if !strings.Contains(answer.Run.Screen, "snapshot s1 Notes w-7") {
		t.Fatalf("answered %+v", answer)
	}
}

func TestALaunchedAppThatShowsNoWindowComesBackWithHowToOpenOne(t *testing.T) {
	desktop := standInDesktop(t)

	answer := desktop.act(context.Background(), []string{"launch", "Hidden"})

	if answer.Run.Failure != "" || !strings.Contains(answer.Run.Screen, "WINDOW_NOT_FOUND") || !strings.Contains(answer.Run.Screen, "\"--activate\", \"--headed\"") {
		t.Fatalf("answered %+v", answer)
	}
}

func TestRefusedArgumentsComeBackWithTheCommandsUsageAndNoAnswerWithItsComplaint(t *testing.T) {
	desktop := standInDesktop(t)

	refused := desktop.act(context.Background(), []string{"type", "@s1:e1"})
	silent := desktop.act(context.Background(), []string{"focus", "@s1:e1"})

	if !strings.Contains(refused.Run.Failure, "Usage: agent-desktop type <REF> [TEXT]") {
		t.Fatalf("refused with %q", refused.Run.Failure)
	}
	if !strings.Contains(silent.Run.Failure, "exit status 3") || !strings.Contains(silent.Run.Failure, "nothing answers focus @s1:e1") {
		t.Fatalf("failed with %q", silent.Run.Failure)
	}
}

func TestTheProgramIsToldTheSessionTheAppNamedAndNoOtherOne(t *testing.T) {
	desktop := standInDesktop(t)
	t.Setenv("AGENT_DESKTOP_SESSION", "somebody-elses")
	t.Setenv("AGENT_DESKTOP_AGENT_ID", "somebody-else")

	desktop.act(context.Background(), []string{"click", "@s1:e1"})
	unnamed := desktop.read(t, "environment")
	desktop.station.Answer(context.Background(), browserstation.Request{Kind: commandline.KindAct, Commands: [][]string{{"click", "@s1:e1"}}, Desktop: browserstation.DesktopSession{Name: "session-1", MacOSHelperPath: "/helper"}})
	named := desktop.read(t, "environment")

	if unnamed[0] != "||" || named[0] != "session-1||/helper" {
		t.Fatalf("told %q and then %q", unnamed, named)
	}
}

func TestACommandThisStationNeverRunsIsRefusedBeforeAnythingRuns(t *testing.T) {
	desktop := standInDesktop(t)

	answer := desktop.act(context.Background(), []string{"click", "@s1:e1"}, []string{"snapshot", "--session", "another"})
	reading := desktop.station.Answer(context.Background(), browserstation.Request{Kind: commandline.KindRead, Commands: [][]string{{"click", "@s1:e1"}}})

	if answer.Refusal == "" || !reading.ChangesWhatItRunsOn {
		t.Fatalf("answered %+v and %+v", answer, reading)
	}
	if _, errorValue := os.Stat(filepath.Join(desktop.directory, "asked")); errorValue == nil {
		t.Fatalf("the program was asked %q", desktop.read(t, "asked"))
	}
}

func TestALineStillRunningWhenTheCallRunsOutOfTimeIsStopped(t *testing.T) {
	desktop := standInDesktop(t)
	ctx, cancel := context.WithTimeout(context.Background(), 300*time.Millisecond)
	defer cancel()
	started := time.Now()

	answer := desktop.act(ctx, []string{"snapshot", "--app", "Slow"})

	if !strings.Contains(answer.Run.Failure, stoppedBeforeItsAnswerIs) || time.Since(started) > 10*time.Second {
		t.Fatalf("answered %+v after %s", answer, time.Since(started))
	}
}
