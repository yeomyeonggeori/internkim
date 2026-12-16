package browserstation

import (
	"context"
	"errors"
	"log"
	"sync"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/browser"
)

const longestSessionClose = 5 * time.Second

type Pool struct {
	Browsers         *browser.DeviceBrowsers
	AgentBrowserPath string
	Runner           browser.CommandRunner
	Desks            *Desks

	ReadShownPage       func(ctx context.Context, running browser.DeviceBrowser) (browser.ShownPage, error)
	ReadCookieJarDigest func(ctx context.Context, running browser.DeviceBrowser, address string) (string, error)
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
	runtime, errorValue := pool.RuntimeOf(ctx, request.Requester)
	if errorValue != nil {
		return Answer{}, errorValue
	}
	return Station{Runtime: runtime, Desk: pool.Desks.of(request.Requester)}.Answer(ctx, request), nil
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
