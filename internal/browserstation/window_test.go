package browserstation

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/browser"
	"github.com/yeomyeonggeori/internkim/internal/commandline"
)

type windowRecord struct {
	events []string
}

func windowedPool(t *testing.T, record *windowRecord) Pool {
	t.Helper()
	launch := func(context.Context, browser.DeviceBrowserLaunch) (browser.RunningDeviceBrowser, error) {
		return identifiedDeviceBrowser{recordedDeviceBrowser: &recordedDeviceBrowser{record: &stoppingRecord{}, exited: make(chan struct{})}, processID: 4242}, nil
	}
	return Pool{
		Browsers: browser.NewDeviceBrowsers(browser.DeviceBrowserSettings{Kind: browser.ChromeBrowser, ExecutablePath: "chrome", StateDirectory: t.TempDir(), FirstPort: unusedLocalPort(t), Launch: launch}),
		Runner:   &recordedRunner{answer: func([]string) string { return `{"success":true,"data":{}}` }},
		Desks:    &Desks{},
		ReadShownPage: func(context.Context, browser.DeviceBrowser) (browser.ShownPage, error) {
			record.events = append(record.events, "read the shown page")
			return browser.ShownPage{URL: "https://portal.example.com/login"}, nil
		},
		ReadCookieJarDigest: func(context.Context, browser.DeviceBrowser, string) (string, error) { return "cookies", nil },
		ShowWindows: func(context.Context, browser.DeviceBrowser) error {
			record.events = append(record.events, "show")
			return nil
		},
		HideWindows: func(context.Context, browser.DeviceBrowser) error {
			record.events = append(record.events, "hide")
			return nil
		},
	}
}

func TestAWindowedBrowserComesForwardBeforeItsPageIsReadAndGoesAwayOnceTakenBack(t *testing.T) {
	record := &windowRecord{}
	pool := windowedPool(t, record)
	requester := "sample@example.com"

	handed, errorValue := pool.Answer(context.Background(), Request{Requester: requester, Kind: KindHandOver, HeldUntil: time.Now().Add(time.Minute)})
	if errorValue != nil || handed.Page == nil || !handed.Page.Windowed {
		t.Fatalf("handing over answered %+v, %v", handed, errorValue)
	}
	if handed.Page.ProcessID != 4242 {
		t.Fatalf("handing over named process %d, want 4242 so the app can keep its bar over that browser's window", handed.Page.ProcessID)
	}
	if _, errorValue := pool.Answer(context.Background(), Request{Requester: requester, Kind: KindTakeBack}); errorValue != nil {
		t.Fatal(errorValue)
	}

	want := []string{"show", "read the shown page", "read the shown page", "hide"}
	if !equalEvents(record.events, want) {
		t.Fatalf("the window went %v, want %v", record.events, want)
	}
}

func TestAWindowedBrowserIsPutAwayAfterTheAgentsCommandsButNotWhileTheRequesterHoldsIt(t *testing.T) {
	record := &windowRecord{}
	pool := windowedPool(t, record)
	requester := "sample@example.com"
	act := Request{Requester: requester, Kind: commandline.KindAct, Commands: [][]string{{"open", "https://portal.example.com"}}}

	if _, errorValue := pool.Answer(context.Background(), act); errorValue != nil {
		t.Fatal(errorValue)
	}
	pool.Browsers.HoldUntil(requester, time.Now().Add(time.Minute))
	if _, errorValue := pool.Answer(context.Background(), act); errorValue != nil {
		t.Fatal(errorValue)
	}

	if !equalEvents(record.events, []string{"hide"}) {
		t.Fatalf("the window went %v, want it hidden once, after the command nobody held", record.events)
	}
}

type pagesWhoseEndIsRecorded struct {
	recordedPages
	record *windowRecord
}

func (pages *pagesWhoseEndIsRecorded) Close() {
	pages.record.events = append(pages.record.events, "leave the pages")
}

func TestABrowserTakenInTheMiddleOfACallIsShownOnlyOnceThatCallHasLetItGo(t *testing.T) {
	record := &windowRecord{}
	pool := windowedPool(t, record)
	pool.AttendPages = func(context.Context, browser.DeviceBrowser) (attendedPages, error) {
		return &pagesWhoseEndIsRecorded{record: record}, nil
	}
	requester := "sample@example.com"
	handed := make(chan struct{})
	pool.Runner = &recordedRunner{answer: func([]string) string {
		go func() {
			_, _ = pool.Answer(context.Background(), Request{Requester: requester, Kind: KindHandOver, HeldUntil: time.Now().Add(time.Minute)})
			close(handed)
		}()
		time.Sleep(50 * time.Millisecond)
		return succeeded
	}}

	taken, errorValue := pool.Answer(context.Background(), Request{Requester: requester, Kind: commandline.KindAct, Commands: [][]string{{"click", "@e1"}, {"click", "@e2"}}})
	<-handed

	if errorValue != nil || !errors.Is(taken.Run.Interruption, ErrInTheRequestersHands) {
		t.Fatalf("the interrupted call answered %+v, %v", taken, errorValue)
	}
	if want := []string{"leave the pages", "hide", "show", "read the shown page"}; !equalEvents(record.events, want) {
		t.Fatalf("the window went %v, want %v", record.events, want)
	}
}

func TestMolisPagesAreNeverToldToShowOrHide(t *testing.T) {
	record := &windowRecord{}
	pool := windowedPool(t, record)
	pool.Browsers = poolShowing(t, "https://portal.example.com/login", "").Browsers

	handed, errorValue := pool.Answer(context.Background(), Request{Requester: "sample@example.com", Kind: KindHandOver, HeldUntil: time.Now().Add(time.Minute)})

	if errorValue != nil || handed.Page.Windowed || handed.Page.ProcessID != 0 || !equalEvents(record.events, []string{"read the shown page"}) {
		t.Fatalf("handing Moli over answered %+v, %v after %v", handed, errorValue, record.events)
	}
}

type identifiedDeviceBrowser struct {
	*recordedDeviceBrowser
	processID int
}

func (browser identifiedDeviceBrowser) ProcessID() int {
	return browser.processID
}

func equalEvents(got []string, want []string) bool {
	if len(got) != len(want) {
		return false
	}
	for index := range got {
		if got[index] != want[index] {
			return false
		}
	}
	return true
}
