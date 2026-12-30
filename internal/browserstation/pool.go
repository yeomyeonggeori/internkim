package browserstation

import (
	"context"
	"errors"
	"log"
	"sync"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/browser"
	"github.com/yeomyeonggeori/internkim/internal/commandline"
)

const longestSessionClose = 5 * time.Second

type Pool struct {
	Browsers         *browser.DeviceBrowsers
	AgentBrowserPath string
	Runner           browser.CommandRunner
	Desks            *Desks

	TakesOnlyCarriedFiles bool

	ReadShownPage       func(ctx context.Context, running browser.DeviceBrowser) (browser.ShownPage, error)
	ReadCookieJarDigest func(ctx context.Context, running browser.DeviceBrowser, address string) (string, error)
	ShowWindows         func(ctx context.Context, running browser.DeviceBrowser) error
	HideWindows         func(ctx context.Context, running browser.DeviceBrowser) error

	AttendPages func(ctx context.Context, running browser.DeviceBrowser) (attendedPages, error)
}

func (pool Pool) RuntimeOf(ctx context.Context, requester string) (browser.AgentBrowserRuntime, error) {
	running, errorValue := pool.browserOf(ctx, requester)
	if errorValue != nil {
		return browser.AgentBrowserRuntime{}, errorValue
	}
	return pool.runtimeOf(running), nil
}

func (pool Pool) browserOf(ctx context.Context, requester string) (browser.DeviceBrowser, error) {
	if pool.Browsers == nil {
		return browser.DeviceBrowser{}, errors.New("capabilityd runs no device browsers")
	}
	return pool.Browsers.BrowserFor(ctx, requester)
}

func (pool Pool) runtimeOf(running browser.DeviceBrowser) browser.AgentBrowserRuntime {
	return browser.AgentBrowserRuntime{
		CommandPath: pool.AgentBrowserPath,
		CDPURL:      running.DevtoolsURL,
		CDPToken:    running.Token,
		SessionName: running.SessionName,
		Runner:      pool.Runner,
	}
}

func (pool Pool) Answer(ctx context.Context, request Request) (Answer, error) {
	switch request.Kind {
	case KindHandOver:
		return pool.handOver(ctx, request)
	case KindTakeBack:
		return pool.takeBack(ctx, request)
	case KindShowScreen:
		return pool.showScreen(ctx, request)
	case KindLetGo:
		pool.Browsers.Release(request.Requester)
		return Answer{}, nil
	}
	running, errorValue := pool.browserOf(ctx, request.Requester)
	if errorValue != nil {
		return Answer{}, errorValue
	}
	endCall := pool.Desks.of(request.Requester).beginACall()
	defer endCall()
	answer := pool.runCommands(ctx, request, running)
	pool.keepOutOfTheWay(ctx, request.Requester, running)
	return answer, nil
}

func (pool Pool) runCommands(ctx context.Context, request Request, running browser.DeviceBrowser) Answer {
	files, errorValue := pool.placeFiles(ctx, request.Requester, request.Files)
	if errorValue != nil {
		return Answer{Run: commandline.Run{Planned: len(request.Commands), Interruption: errorValue}}
	}
	pages := pool.attendPages(ctx, running)
	defer pages.Close()
	return Station{Runtime: pool.runtimeOf(running), Desk: pool.Desks.of(request.Requester), Files: files, Pages: pages}.Answer(ctx, request)
}

func (pool Pool) keepOutOfTheWay(ctx context.Context, requester string, running browser.DeviceBrowser) {
	if !pool.Browsers.ShowsWindows() || pool.Browsers.IsHeldFor(requester) {
		return
	}
	if errorValue := pool.hideWindows(ctx, running); errorValue != nil {
		log.Printf("tool.browser.window_not_hidden: %v", errorValue)
	}
}

func (pool Pool) showWindows(ctx context.Context, running browser.DeviceBrowser) error {
	if pool.ShowWindows == nil {
		return browser.ShowWindows(ctx, running)
	}
	return pool.ShowWindows(ctx, running)
}

func (pool Pool) hideWindows(ctx context.Context, running browser.DeviceBrowser) error {
	if pool.HideWindows == nil {
		return browser.HideWindows(ctx, running)
	}
	return pool.HideWindows(ctx, running)
}

func (pool Pool) Stop() {
	if pool.Browsers == nil {
		return
	}
	pool.closeSessions()
	pool.Browsers.StopAll()
}

func (pool Pool) closeSessions() {
	closing, cancel := context.WithTimeout(context.Background(), longestSessionClose)
	defer cancel()
	var waiting sync.WaitGroup
	for _, running := range pool.Browsers.Running() {
		waiting.Go(func() {
			if errorValue := pool.runtimeOf(running).CloseSession(closing); errorValue != nil {
				log.Printf("tool.browser.session_not_closed: session=%s: %v", running.SessionName, errorValue)
			}
		})
	}
	waiting.Wait()
}
