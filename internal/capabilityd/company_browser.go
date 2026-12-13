package capabilityd

import (
	"context"

	browserruntime "github.com/yeomyeonggeori/internkim/internal/browser"
	"github.com/yeomyeonggeori/internkim/internal/browserstation"
	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

const (
	browserReadToolName = "browser_read"
	browserActToolName  = "browser_act"
	browserProvider     = "device"
)

func (service Service) companyStations() browserstation.Pool {
	return browserstation.Pool{
		Browsers:         service.DeviceBrowsers,
		AgentBrowserPath: service.Configuration.WithDefaults().AgentBrowserPath,
		Runner:           service.browserCommandRunner(),
	}
}

func (service Service) deviceBrowserRuntime(ctx context.Context, requestContext capabilities.ToolInvokeContext) (browserruntime.AgentBrowserRuntime, error) {
	return service.companyStations().RuntimeOf(ctx, requestContext.RequesterEmail)
}

func browserCallOf(request capabilities.ToolInvokeRequest) (browserstation.Request, string) {
	input, errorValue := decodeCommandLinesInput(request.Input)
	if errorValue != nil {
		return browserstation.Request{}, errorValue.Error()
	}
	return browserstation.Request{
		Requester: requesterKeyOf(request.Context),
		Kind:      commandKindByToolName[request.ToolName],
		Commands:  input.Commands,
	}, ""
}

func browserResponse(toolName string, answer browserstation.Answer) (capabilities.ToolInvokeResponse, error) {
	if answer.Refusal != "" {
		return deviceBrowserFailedResponse(toolName, refusalNamingTheAct(answer.Refusal, answer.ChangesWhatItRunsOn, browserActToolName)), nil
	}
	return commandLinesResponse(toolName, browserProvider, answer.Run, interruptionAsItSays)
}
