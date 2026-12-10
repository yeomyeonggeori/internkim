package commandline

import (
	"errors"
	"slices"
	"strings"
	"testing"
)

func TestAReadRefusesACommandThatChangesTheDesktopAndAnActRunsEither(t *testing.T) {
	if _, errorValue := NewCall(KindRead, "agent-desktop", []string{"snapshot", "--app", "Finder", "-i"}, TheRequestersComputer); errorValue != nil {
		t.Fatal(errorValue)
	}
	_, errorValue := NewCall(KindRead, "agent-desktop", []string{"click", "@s1:e2"}, TheRequestersComputer)
	if !errors.Is(errorValue, ErrChangesWhatItRunsOn) {
		t.Fatalf("a read that clicks was answered %v", errorValue)
	}
	for _, arguments := range [][]string{{"snapshot", "-i"}, {"list-windows"}, {"click", "@s1:e2"}} {
		call, errorValue := NewCall(KindAct, "agent-desktop", arguments, TheRequestersComputer)
		if errorValue != nil || !slices.Equal(call.Arguments, arguments) {
			t.Errorf("an act of %v was built %+v, %v", arguments, call, errorValue)
		}
	}
}

func TestAReadNamesOnlyTheCommandsThatChangeNothing(t *testing.T) {
	_, errorValue := NewCall(KindRead, "agent-desktop", []string{"session"}, TheRequestersComputer)
	if errorValue == nil || !strings.Contains(errorValue.Error(), "snapshot") || strings.Contains(errorValue.Error(), "click") {
		t.Fatalf("an unknown read was answered %v", errorValue)
	}
}

func TestACommandOutsideBothListsIsRefusedWithTheListThatIsRun(t *testing.T) {
	for _, command := range []string{"mcp", "batch", "session", "--headed", ""} {
		_, errorValue := NewCall(KindAct, "agent-desktop", []string{command, "x"}, TheRequestersComputer)
		if errorValue == nil || !strings.Contains(errorValue.Error(), "click") {
			t.Errorf("%q was answered %v", command, errorValue)
		}
	}
	if _, errorValue := NewCall(KindRead, "agent-desktop", nil, TheRequestersComputer); errorValue == nil {
		t.Error("a call with no arguments was built")
	}
}

func TestAnOptionThatRunsPageJavaScriptTurnsAReadCommandIntoAnAct(t *testing.T) {
	for _, arguments := range [][]string{{"wait", "--fn", "document.readyState === 'complete'"}, {"wait", "--fn=window.done"}} {
		_, errorValue := NewCall(KindRead, "agent-browser", arguments, TheCompanyComputer)
		if !errors.Is(errorValue, ErrChangesWhatItRunsOn) || !strings.Contains(errorValue.Error(), "--fn") {
			t.Errorf("a read of %v was answered %v", arguments, errorValue)
		}
		call, errorValue := NewCall(KindAct, "agent-browser", arguments, TheCompanyComputer)
		if errorValue != nil || !call.Acts() {
			t.Errorf("an act of %v was built %+v, %v", arguments, call, errorValue)
		}
	}
	call, errorValue := NewCall(KindRead, "agent-browser", []string{"wait", "--load", "networkidle"}, TheCompanyComputer)
	if errorValue != nil || call.Acts() {
		t.Fatalf("a wait for a load state was built %+v, %v", call, errorValue)
	}
}

func TestACompanyScreenshotTakesTheValueOfItsFormatButNoFileName(t *testing.T) {
	call, errorValue := NewCall(KindRead, "agent-browser", []string{"screenshot", "--screenshot-format", "jpeg", "--screenshot-quality", "80"}, TheCompanyComputer)
	if errorValue != nil || !call.WritesAPicture() {
		t.Fatalf("a jpeg screenshot was built %+v, %v", call, errorValue)
	}
	_, errorValue = NewCall(KindRead, "agent-browser", []string{"screenshot", "--screenshot-format", "jpeg", "/etc/cron.d/job"}, TheCompanyComputer)
	if errorValue == nil || !strings.Contains(errorValue.Error(), "/etc/cron.d/job") {
		t.Fatalf("a screenshot naming a file was answered %v", errorValue)
	}
	snapshot, _ := NewCall(KindRead, "agent-browser", []string{"snapshot"}, TheCompanyComputer)
	if snapshot.WritesAPicture() {
		t.Fatal("a snapshot was taken for a picture")
	}
}

func TestTheDesktopsTextTravelsOnStandardInputAndNeverAsAnArgument(t *testing.T) {
	for _, example := range []struct {
		line      []string
		arguments []string
	}{
		{[]string{"type", "@s1:e2", "분기 보고서"}, []string{"type", "@s1:e2", "--stdin"}},
		{[]string{"set-value", "@s1:e2", "분기 보고서", "--timeout-ms", "900"}, []string{"set-value", "@s1:e2", "--timeout-ms", "900", "--stdin"}},
		{[]string{"clipboard-set", "분기 보고서"}, []string{"clipboard-set", "--stdin"}},
	} {
		line := slices.Clone(example.line)
		call, errorValue := NewCall(KindAct, "agent-desktop", line, TheRequestersComputer)
		if errorValue != nil || !slices.Equal(call.Arguments, example.arguments) || call.Text != "분기 보고서" {
			t.Errorf("%v built %+v (%v)", example.line, call, errorValue)
		}
		if !slices.Equal(line, example.line) {
			t.Errorf("the caller's line became %v", line)
		}
	}
}

func TestADesktopLineWithoutItsTextIsSentAsWritten(t *testing.T) {
	for _, line := range [][]string{{"clipboard-set", "--image", "/tmp/chart.png"}, {"type", "@s1:e2", "--", "-5"}, {"type", "@s1:e2"}} {
		call, errorValue := NewCall(KindAct, "agent-desktop", line, TheRequestersComputer)
		if errorValue != nil || !slices.Equal(call.Arguments, line) || call.Text != "" {
			t.Errorf("%v built %+v (%v)", line, call, errorValue)
		}
	}
}

func TestNoCommandIsBothAReadAndAnAct(t *testing.T) {
	for name, program := range Programs {
		for _, command := range program.Read {
			if program.Acts(command) {
				t.Errorf("%s %q is listed as both", name, command)
			}
		}
	}
}

func TestAScreenshotIsLiftedOutOfTheEnvelope(t *testing.T) {
	output := `{"version":"2.6","ok":true,"command":"screenshot","data":{"data":"aGVsbG8=","format":"png","height":2,"width":3}}`
	screenshot, isScreenshot := ScreenshotOf(output)
	if !isScreenshot || screenshot.PNGBase64 != "aGVsbG8=" {
		t.Fatalf("lifted %+v (%v)", screenshot, isScreenshot)
	}
	if strings.Contains(screenshot.Remainder, "aGVsbG8=") || !strings.Contains(screenshot.Remainder, `"width":3`) {
		t.Fatalf("the remainder is %s", screenshot.Remainder)
	}
	if _, isScreenshot := ScreenshotOf(`{"ok":true,"command":"snapshot","data":{"tree":{}}}`); isScreenshot {
		t.Fatal("a snapshot was read as a screenshot")
	}
}

func TestTheEnvelopeIsTheLastLineSoANoticeBeforeItIsNotReadAsOne(t *testing.T) {
	envelope, errorValue := ReadEnvelope("a notice on the first line\n" + `{"ok":false,"command":"click","error":{"code":"STALE_REF"}}`)
	if errorValue != nil || envelope.Succeeded() {
		t.Fatalf("read %+v, %v", envelope, errorValue)
	}
	if _, errorValue := ReadEnvelope("not json"); errorValue == nil {
		t.Fatal("prose was read as an envelope")
	}
}

func TestABrowserCallAsksForJSONAndKeepsItsTextInItsLine(t *testing.T) {
	for _, place := range []Place{TheRequestersComputer, TheCompanyComputer} {
		call, errorValue := NewCall(KindAct, "agent-browser", []string{"fill", "@e3", "분기 보고서"}, place)
		if errorValue != nil || !slices.Equal(call.Arguments, []string{"fill", "@e3", "분기 보고서", "--json"}) || call.Text != "" || call.Place != place {
			t.Errorf("on %s built %+v (%v)", place, call, errorValue)
		}
	}
}

func TestAProgramOutsideTheSetIsRefusedByName(t *testing.T) {
	_, errorValue := NewCall(KindAct, "osascript", []string{"click"}, TheRequestersComputer)
	if errorValue == nil || !strings.Contains(errorValue.Error(), "agent-browser, agent-desktop") {
		t.Fatalf("answered %v", errorValue)
	}
}

func TestBothEnvelopesSayWhetherTheCommandSucceeded(t *testing.T) {
	for output, succeeded := range map[string]bool{
		`{"ok":true,"command":"click"}`:             true,
		`{"ok":false,"command":"click"}`:            false,
		`{"success":true,"data":{},"error":null}`:   true,
		`{"success":false,"data":null,"error":"x"}`: false,
	} {
		envelope, errorValue := ReadEnvelope(output)
		if errorValue != nil || envelope.Succeeded() != succeeded {
			t.Errorf("%s was read as %+v, %v", output, envelope, errorValue)
		}
	}
}

func TestAnOptionTheDesktopAppRefusesIsRefusedBeforeItIsSent(t *testing.T) {
	for _, example := range []struct {
		program   string
		refused   string
		arguments []string
	}{
		{"agent-desktop", "--cdp", []string{"launch", "Slack", "--cdp"}},
		{"agent-desktop", "--cdp=9222", []string{"launch", "Slack", "--cdp=9222"}},
		{"agent-desktop", "--trace", []string{"snapshot", "--trace", "x"}},
		{"agent-browser", "--auto-connect", []string{"open", "https://example.com", "--auto-connect"}},
		{"agent-browser", "--profile", []string{"open", "https://example.com", "--profile", "Default"}},
		{"agent-browser", "--cdp", []string{"snapshot", "--cdp", "9222"}},
	} {
		_, errorValue := NewCall(KindAct, example.program, example.arguments, TheRequestersComputer)
		if errorValue == nil || !strings.Contains(errorValue.Error(), `"`+example.refused+`"`) {
			t.Errorf("%s %v was answered %v", example.program, example.arguments, errorValue)
		}
	}
	if _, errorValue := NewCall(KindAct, "agent-browser", []string{"connect", "9222"}, TheRequestersComputer); errorValue == nil {
		t.Error("agent-browser was asked to join a browser that is already running")
	}
	filled, errorValue := NewCall(KindAct, "agent-browser", []string{"fill", "@e1", "--", "--profile"}, TheRequestersComputer)
	if errorValue != nil || !slices.Equal(filled.Arguments, []string{"fill", "@e1", "--json", "--", "--profile"}) {
		t.Errorf("text that reads like an option after the end of the options ran as %v (%v)", filled.Arguments, errorValue)
	}
}

func TestTheRequestersBrowserNeverShowsAWindowWhileTheirAppsMay(t *testing.T) {
	hidden, errorValue := NewCall(KindAct, "agent-browser", []string{"open", "https://example.com"}, TheRequestersComputer)
	if errorValue != nil || slices.Contains(hidden.Arguments, "--headed") {
		t.Fatalf("an open ran as %v (%v)", hidden.Arguments, errorValue)
	}
	_, errorValue = NewCall(KindAct, "agent-browser", []string{"open", "https://example.com", "--headed"}, TheRequestersComputer)
	if errorValue == nil || !strings.Contains(errorValue.Error(), "\"--headed\" on the requester's computer") {
		t.Fatalf("a headed browser on the requester's computer was answered %v", errorValue)
	}
	if _, errorValue := NewCall(KindAct, "agent-desktop", []string{"click", "@s1:e2", "--headed"}, TheRequestersComputer); errorValue != nil {
		t.Fatalf("agent-desktop was refused --headed: %v", errorValue)
	}
}
