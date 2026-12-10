package commandline

import (
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

func TestEveryLineIsCheckedBeforeAnyRuns(t *testing.T) {
	_, errorValue := NewCalls(KindAct, "agent-browser", [][]string{{"open", "https://example.com"}, {"batch", "click @e1"}}, TheCompanyComputer)
	if errorValue == nil || !strings.Contains(errorValue.Error(), "command line 2 of 2, nothing was run") {
		t.Fatalf("answered %v", errorValue)
	}
}

func TestEachLineCarriesItsOwnTextWhereverItStands(t *testing.T) {
	calls, errorValue := NewCalls(KindAct, "agent-desktop", [][]string{{"set-value", "@s1:e7", "출장 정산"}, {"click", "@s1:e2"}, {"type", "@s1:e3", "분기 보고서"}}, TheRequestersComputer)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	if calls[0].Text != "출장 정산" || !slices.Contains(calls[0].Arguments, "--stdin") || calls[1].Text != "" || slices.Contains(calls[1].Arguments, "--stdin") || calls[2].Text != "분기 보고서" {
		t.Fatalf("built %+v", calls)
	}
}

func TestACallHoldsAtLeastOneLineAndAtMostTheLimit(t *testing.T) {
	if _, errorValue := NewCalls(KindRead, "agent-browser", nil, TheCompanyComputer); errorValue == nil {
		t.Fatal("a call with no line was built")
	}
	tooMany := slices.Repeat([][]string{{"snapshot"}}, LongestScript+1)
	if _, errorValue := NewCalls(KindRead, "agent-browser", tooMany, TheCompanyComputer); errorValue == nil {
		t.Fatal("a call longer than the limit was built")
	}
}

func TestTheCompanyComputerRefusesWhatWouldNameAFileItWrites(t *testing.T) {
	for _, arguments := range [][]string{{"screenshot", "/etc/cron.d/job"}, {"screenshot", "--full", "page.png"}, {"wait", "--download", "x"}, {"screenshot", "--screenshot-dir", "/tmp"}} {
		if _, errorValue := NewCall(KindRead, "agent-browser", arguments, TheCompanyComputer); errorValue == nil {
			t.Errorf("%v was built for the company computer", arguments)
		}
	}
	for _, arguments := range [][]string{{"screenshot"}, {"screenshot", "--full", "--annotate"}} {
		if _, errorValue := NewCall(KindRead, "agent-browser", arguments, TheCompanyComputer); errorValue != nil {
			t.Errorf("%v was refused: %v", arguments, errorValue)
		}
	}
	if _, errorValue := NewCall(KindRead, "agent-browser", []string{"screenshot"}, TheRequestersComputer); errorValue == nil {
		t.Error("a page's screenshot was sent to the requester's computer, where its picture would stay")
	}
	if _, errorValue := NewCall(KindRead, "agent-desktop", []string{"screenshot", "--app", "Finder"}, TheRequestersComputer); errorValue != nil {
		t.Errorf("a screenshot of the requester's own screen was refused: %v", errorValue)
	}
}

func TestWhatTheModelNeverNeedsIsLeftOutAndAnEnvelopeWithoutItIsUntouched(t *testing.T) {
	call, _ := NewCall(KindRead, "agent-browser", []string{"snapshot"}, TheCompanyComputer)
	readable := call.Readable(`{"success":true,"warning":"Chrome 145.0.0.0 is behind","data":{"lifecycle":{"launched":false},"refs":{"e1":{"name":"Send","role":"button"}},"snapshot":"- button \"Send\" [ref=e1]"}}`)
	if strings.Contains(readable, "lifecycle") || strings.Contains(readable, "warning") || strings.Contains(readable, `"refs"`) || !strings.Contains(readable, "[ref=e1]") {
		t.Fatalf("read %s", readable)
	}
	untouched := `{"success":true,"data":{"snapshot":"- link"}}`
	if call.Readable(untouched) != untouched {
		t.Fatal("an envelope with nothing to leave out was rewritten")
	}
}

func TestTheCatalogOffersAsManyLinesAsACallRuns(t *testing.T) {
	document, errorValue := os.ReadFile(filepath.Join("..", "..", "pkg", "capabilityprotocol", "generated", "capability-tools.json"))
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	var catalog struct {
		Tools []struct {
			Name        string `json:"name"`
			InputSchema struct {
				Properties struct {
					Commands struct {
						MaxItems int `json:"maxItems"`
					} `json:"commands"`
				} `json:"properties"`
			} `json:"inputSchema"`
		} `json:"tools"`
	}
	if errorValue := json.Unmarshal(document, &catalog); errorValue != nil {
		t.Fatal(errorValue)
	}
	offered := 0
	for _, tool := range catalog.Tools {
		if !slices.Contains([]string{"browser_read", "browser_act", "desktop_read", "desktop_act"}, tool.Name) {
			continue
		}
		offered++
		if tool.InputSchema.Properties.Commands.MaxItems != LongestScript {
			t.Errorf("%s offers %d command lines and a call runs %d", tool.Name, tool.InputSchema.Properties.Commands.MaxItems, LongestScript)
		}
	}
	if offered != 4 {
		t.Fatalf("found %d of the four command-line tools in the catalog", offered)
	}
}

func TestAModelCannotChooseWhoseSavedSignInsTheBrowserLoads(t *testing.T) {
	for _, line := range [][]string{
		{"open", "https://example.com", "--session-name", "internkim-device-0123456789abcdef"},
		{"open", "https://example.com", "--restore=internkim-device-0123456789abcdef"},
		{"open", "https://example.com", "--restore-save", "always"},
		{"open", "https://example.com", "--headers", "{\"Authorization\":\"Bearer stolen\"}"},
		{"open", "https://example.com", "--relaunch"},
	} {
		for _, place := range []Place{TheCompanyComputer, TheRequestersComputer} {
			if _, errorValue := NewCall(KindAct, "agent-browser", line, place); errorValue == nil {
				t.Errorf("%v ran on %s, so the model chose what state the browser loads", line, place)
			}
		}
	}
}
