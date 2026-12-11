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
	Guards           *RequestGuards
	AgentBrowserPath string
	Runner           browser.CommandRunner
}

func (pool Pool) RuntimeOf(ctx context.Context, requester string) (browser.AgentBrowserRuntime, error) {
	if pool.Browsers == nil {
		return browser.AgentBrowserRuntime{}, errors.New("capabilityd runs no device browsers")
	}
	running, errorValue := pool.Browsers.BrowserFor(ctx, requester)
	if errorValue != nil {
		return browser.AgentBrowserRuntime{}, errorValue
	}
	return pool.runtimeOf(running), nil
}

func (pool Pool) runtimeOf(running browser.DeviceBrowser) browser.AgentBrowserRuntime {
	return browser.AgentBrowserRuntime{
		CommandPath: pool.AgentBrowserPath,
		CDPURL:      running.DevtoolsURL,
		SessionName: running.SessionName,
		Runner:      pool.Runner,
	}
}

func (pool Pool) Answer(ctx context.Context, request Request) (Answer, error) {
	runtime, errorValue := pool.RuntimeOf(ctx, request.Requester)
	if errorValue != nil {
		return Answer{}, errorValue
	}
	guard, errorValue := pool.Guards.GuardFor(ctx, runtime.CDPURL)
	if errorValue != nil {
		log.Printf("tool.browser.request_guard_unavailable: %v", errorValue)
		return Answer{Refusal: "the device browser could not hold its pages' requests for the requester's approval, so this call was not done: " + errorValue.Error()}, nil
	}
	return Station{Runtime: runtime, Guard: guard}.Answer(ctx, request), nil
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
