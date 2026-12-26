package capabilityd

import (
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
		Desks:            service.companyDesks,

		ReadShownPage:       service.readShownPage,
		ReadCookieJarDigest: service.readCookieJarDigest,
	}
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
	return stationResponse(toolName, browserProvider, browserActToolName, answer)
}

func stationResponse(toolName string, provider string, actToolName string, answer browserstation.Answer) (capabilities.ToolInvokeResponse, error) {
	if answer.Refusal != "" {
		return commandFailedResponse(toolName, provider, refusalNamingTheAct(answer.Refusal, answer.ChangesWhatItRunsOn, actToolName)), nil
	}
	return commandLinesResponse(toolName, provider, answer.Run, interruptionAsItSays)
}
