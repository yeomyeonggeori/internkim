package capabilityd

import (
	"context"
	"os"

	browserruntime "github.com/yeomyeonggeori/internkim/internal/browser"
	"github.com/yeomyeonggeori/internkim/internal/commandline"
)

const (
	browserReadToolName = "browser_read"
	browserActToolName  = "browser_act"
	browserProgram      = "agent-browser"
	browserProvider     = "device"
)

type companyBrowser struct {
	runtime  browserruntime.AgentBrowserRuntime
	guard    pageRequestGuard
	toolName string
	held     browserruntime.GuardedRequests
}

func (browser *companyBrowser) run(ctx context.Context, call commandline.Call) (commandStep, error) {
	output, errorValue := browser.runtime.RunCommandLine(ctx, call.Arguments)
	if errorValue != nil {
		return commandStep{}, errorValue
	}
	step := commandStep{call: call, answer: commandline.Answer{Output: string(output)}}
	return stepWithTheSavedPicture(step), nil
}

func stepWithTheSavedPicture(step commandStep) commandStep {
	savedPath := step.envelope().Data.Path
	if savedPath == "" || step.call.Acts() || !step.envelope().Succeeded() {
		return step
	}
	picture, errorValue := os.ReadFile(savedPath)
	if errorValue != nil {
		return step
	}
	_ = os.Remove(savedPath)
	step.picture = picture
	return step
}

func (*companyBrowser) scopeOf(string) commandline.Scope {
	return commandline.Scope{}
}

func (*companyBrowser) remember(string, commandline.Scope) {}

func (browser *companyBrowser) holdsAfter(ctx context.Context, _ commandStep) bool {
	return browser.holdsAnything(ctx)
}

func (browser *companyBrowser) holdsAnything(ctx context.Context) bool {
	browser.guard.Settle(ctx)
	browser.held = takeWithheld(browser.guard, browser.toolName)
	return len(browser.held.Held) > 0
}
