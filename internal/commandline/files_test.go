package commandline

import (
	"errors"
	"slices"
	"testing"
)

func TestAnUploadNamesItsFilesAfterItsElementAndEachIsPutWhereItIs(t *testing.T) {
	for _, line := range [][]string{{"upload", "@e3", "a.png", "b.png"}, {"upload", "@e3", "--", "a.png", "b.png"}, {"upload", "--", "@e3", "a.png", "b.png"}} {
		call, errorValue := NewCall(KindAct, "agent-browser", line)
		if errorValue != nil || !slices.Equal(call.Files(), []string{"a.png", "b.png"}) {
			t.Fatalf("%v names the files %v, %v", line, call.Files(), errorValue)
		}
		placed, errorValue := call.WithFilesAt(func(file string) (string, error) { return "/placed/" + file, nil })
		if errorValue != nil || !slices.Equal(placed.Files(), []string{"/placed/a.png", "/placed/b.png"}) || !slices.Equal(placed.Line, line) || !slices.Contains(placed.Arguments, "@e3") {
			t.Fatalf("%v was placed as %+v, %v", line, placed, errorValue)
		}
	}
}

func TestACommandThatTakesNoFileHasNone(t *testing.T) {
	call, _ := NewCall(KindAct, "agent-browser", []string{"fill", "@e3", "/Users/sample/a.png"})
	if len(call.Files()) != 0 {
		t.Fatalf("fill names the files %v", call.Files())
	}
}

func TestAFileThatIsNowhereStopsTheCall(t *testing.T) {
	call, _ := NewCall(KindAct, "agent-browser", []string{"upload", "@e3", "a.png"})
	missing := errors.New("no such file")
	if _, errorValue := call.WithFilesAt(func(string) (string, error) { return "", missing }); !errors.Is(errorValue, missing) {
		t.Fatalf("answered %v", errorValue)
	}
}
