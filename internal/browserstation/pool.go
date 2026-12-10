package browserstation

import (
	"context"
	"errors"
	"log"

	"github.com/yeomyeonggeori/internkim/internal/browser"
)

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
	return browser.AgentBrowserRuntime{
		CommandPath: pool.AgentBrowserPath,
		CDPURL:      running.DevtoolsURL,
		SessionName: running.SessionName,
		Runner:      pool.Runner,
	}, nil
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
