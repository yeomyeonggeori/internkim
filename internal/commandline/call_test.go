package commandline

import (
	"errors"
	"slices"
	"strings"
	"testing"
)

func TestAReadRefusesACommandThatChangesTheDesktopAndAnActRunsEither(t *testing.T) {
	if _, errorValue := NewCall(KindRead, "agent-desktop", []string{"snapshot", "--app", "Finder", "-i"}, "", TheRequestersComputer); errorValue != nil {
		t.Fatal(errorValue)
	}
	_, errorValue := NewCall(KindRead, "agent-desktop", []string{"click", "@s1:e2"}, "", TheRequestersComputer)
	if !errors.Is(errorValue, ErrChangesWhatItRunsOn) {
		t.Fatalf("a read that clicks was answered %v", errorValue)
	}
	for _, arguments := range [][]string{{"snapshot", "-i"}, {"list-windows"}, {"click", "@s1:e2"}} {
		call, errorValue := NewCall(KindAct, "agent-desktop", arguments, "", TheRequestersComputer)
		if errorValue != nil || !slices.Equal(call.Arguments, arguments) {
			t.Errorf("an act of %v was built %+v, %v", arguments, call, errorValue)
		}
	}
}

func TestAReadNamesOnlyTheCommandsThatChangeNothing(t *testing.T) {
	_, errorValue := NewCall(KindRead, "agent-desktop", []string{"session"}, "", TheRequestersComputer)
	if errorValue == nil || !strings.Contains(errorValue.Error(), "snapshot") || strings.Contains(errorValue.Error(), "click") {
		t.Fatalf("an unknown read was answered %v", errorValue)
	}
}

func TestACommandOutsideBothListsIsRefusedWithTheListThatIsRun(t *testing.T) {
	for _, command := range []string{"mcp", "batch", "session", "--headed", ""} {
		_, errorValue := NewCall(KindAct, "agent-desktop", []string{command, "x"}, "", TheRequestersComputer)
		if errorValue == nil || !strings.Contains(errorValue.Error(), "click") {
			t.Errorf("%q was answered %v", command, errorValue)
		}
	}
	if _, errorValue := NewCall(KindRead, "agent-desktop", nil, "", TheRequestersComputer); errorValue == nil {
		t.Error("a call with no arguments was built")
	}
}

func TestAnOptionThatRunsPageJavaScriptTurnsAReadCommandIntoAnAct(t *testing.T) {
	for _, arguments := range [][]string{{"wait", "--fn", "document.readyState === 'complete'"}, {"wait", "--fn=window.done"}} {
		_, errorValue := NewCall(KindRead, "agent-browser", arguments, "", TheCompanyComputer)
		if !errors.Is(errorValue, ErrChangesWhatItRunsOn) || !strings.Contains(errorValue.Error(), "--fn") {
			t.Errorf("a read of %v was answered %v", arguments, errorValue)
		}
		call, errorValue := NewCall(KindAct, "agent-browser", arguments, "", TheCompanyComputer)
		if errorValue != nil || !call.Acts() {
			t.Errorf("an act of %v was built %+v, %v", arguments, call, errorValue)
		}
	}
	call, errorValue := NewCall(KindRead, "agent-browser", []string{"wait", "--load", "networkidle"}, "", TheCompanyComputer)
	if errorValue != nil || call.Acts() {
		t.Fatalf("a wait for a load state was built %+v, %v", call, errorValue)
	}
}

func TestACompanyScreenshotTakesTheValueOfItsFormatButNoFileName(t *testing.T) {
	call, errorValue := NewCall(KindRead, "agent-browser", []string{"screenshot", "--screenshot-format", "jpeg", "--screenshot-quality", "80"}, "", TheCompanyComputer)
	if errorValue != nil || !call.WritesAPicture() {
		t.Fatalf("a jpeg screenshot was built %+v, %v", call, errorValue)
	}
	_, errorValue = NewCall(KindRead, "agent-browser", []string{"screenshot", "--screenshot-format", "jpeg", "/etc/cron.d/job"}, "", TheCompanyComputer)
	if errorValue == nil || !strings.Contains(errorValue.Error(), "/etc/cron.d/job") {
		t.Fatalf("a screenshot naming a file was answered %v", errorValue)
	}
	snapshot, _ := NewCall(KindRead, "agent-browser", []string{"snapshot"}, "", TheCompanyComputer)
	if snapshot.WritesAPicture() {
		t.Fatal("a snapshot was taken for a picture")
	}
}

func TestTextTravelsOnStandardInputAndNeverAsAnArgument(t *testing.T) {
	arguments := []string{"type", "@s1:e2"}
	call, errorValue := NewCall(KindAct, "agent-desktop", arguments, "분기 보고서", TheRequestersComputer)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	if !slices.Equal(call.Arguments, []string{"type", "@s1:e2", "--stdin"}) || call.Text != "분기 보고서" {
		t.Fatalf("built %+v", call)
	}
	if len(arguments) != 2 {
		t.Fatal("the caller's arguments were changed")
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

func TestABrowserCallAsksForJSONInAVisibleWindowAndCarriesItsTextLast(t *testing.T) {
	call, errorValue := NewCall(KindAct, "agent-browser", []string{"fill", "@e3"}, "분기 보고서", TheRequestersComputer)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	if call.Program != "agent-browser" || !slices.Equal(call.Arguments, []string{"fill", "@e3", "--json", "분기 보고서"}) || call.Text != "" {
		t.Fatalf("built %+v", call)
	}
}

func TestTheCompanyComputerRunsAPageWithoutTheWindowTheRequestersComputerShows(t *testing.T) {
	call, errorValue := NewCall(KindAct, "agent-browser", []string{"fill", "@e3"}, "분기 보고서", TheCompanyComputer)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	if !slices.Equal(call.Arguments, []string{"fill", "@e3", "--json", "분기 보고서"}) || call.Place != TheCompanyComputer {
		t.Fatalf("built %+v", call)
	}
}

func TestAProgramOutsideTheSetIsRefusedByName(t *testing.T) {
	_, errorValue := NewCall(KindAct, "osascript", []string{"click"}, "", TheRequestersComputer)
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
		_, errorValue := NewCall(KindAct, example.program, example.arguments, "", TheRequestersComputer)
		if errorValue == nil || !strings.Contains(errorValue.Error(), `"`+example.refused+`"`) {
			t.Errorf("%s %v was answered %v", example.program, example.arguments, errorValue)
		}
	}
	if _, errorValue := NewCall(KindAct, "agent-browser", []string{"connect", "9222"}, "", TheRequestersComputer); errorValue == nil {
		t.Error("agent-browser was asked to join a browser that is already running")
	}
	if _, errorValue := NewCall(KindAct, "agent-browser", []string{"fill", "@e1"}, "--profile", TheRequestersComputer); errorValue != nil {
		t.Errorf("text that reads like an option was refused: %v", errorValue)
	}
}

func TestTheRequestersBrowserStaysHiddenUnlessTheModelShowsIt(t *testing.T) {
	hidden, errorValue := NewCall(KindAct, "agent-browser", []string{"open", "https://example.com"}, "", TheRequestersComputer)
	if errorValue != nil || slices.Contains(hidden.Arguments, "--headed") {
		t.Fatalf("an open the model did not ask to show ran as %v (%v)", hidden.Arguments, errorValue)
	}
	shown, errorValue := NewCall(KindAct, "agent-browser", []string{"open", "https://example.com", "--headed"}, "", TheRequestersComputer)
	if errorValue != nil || !slices.Contains(shown.Arguments, "--headed") {
		t.Fatalf("an open the model asked to show ran as %v (%v)", shown.Arguments, errorValue)
	}
}
