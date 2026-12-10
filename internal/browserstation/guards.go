package browserstation

import (
	"context"
	"sync"

	"github.com/yeomyeonggeori/internkim/internal/browser"
)

type Guard interface {
	IsGuarding(context.Context, string) bool
	Settle(context.Context)
	TakeWithheld() browser.GuardedRequests
	Resend(context.Context, browser.WithheldRequest, string, func() error) error
	HandOver()
	TakeBack()
	CookieJarDigest(context.Context, string) (string, error)
	Close()
}

type RequestGuards struct {
	Attach func(context.Context, string) (Guard, error)
	mutex  sync.Mutex
	guards map[string]Guard
}

func attachRequestGuard(ctx context.Context, devtoolsURL string) (Guard, error) {
	guard, errorValue := browser.GuardRequests(ctx, devtoolsURL)
	if errorValue != nil {
		return nil, errorValue
	}
	return guard, nil
}

func (guards *RequestGuards) GuardFor(ctx context.Context, devtoolsURL string) (Guard, error) {
	guards.mutex.Lock()
	defer guards.mutex.Unlock()
	if guard, isKnown := guards.guards[devtoolsURL]; isKnown {
		if guard.IsGuarding(ctx, devtoolsURL) {
			return guard, nil
		}
		delete(guards.guards, devtoolsURL)
		go guard.Close()
	}
	attach := guards.Attach
	if attach == nil {
		attach = attachRequestGuard
	}
	guard, errorValue := attach(ctx, devtoolsURL)
	if errorValue != nil {
		return nil, errorValue
	}
	if guards.guards == nil {
		guards.guards = map[string]Guard{}
	}
	guards.guards[devtoolsURL] = guard
	return guard, nil
}
