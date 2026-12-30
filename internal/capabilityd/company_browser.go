package capabilityd

import (
	"context"

	"github.com/yeomyeonggeori/internkim/internal/browserstation"
	"github.com/yeomyeonggeori/internkim/internal/capabilities"
	"github.com/yeomyeonggeori/internkim/internal/commandline"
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

		TakesOnlyCarriedFiles: true,

		ReadShownPage:       service.readShownPage,
		ReadCookieJarDigest: service.readCookieJarDigest,
	}
}

func browserCallOf(request capabilities.ToolInvokeRequest) (browserstation.Request, string) {
	input, errorValue := decodeCommandLinesInput(request.Input)
	if errorValue != nil {
		return browserstation.Request{}, errorValue.Error()
	}
	kind := commandKindByToolName[request.ToolName]
	if _, errorValue := commandline.NewCalls(kind, browserstation.Program, input.Commands); errorValue != nil {
		return browserstation.Request{}, commandLinesRefusal(errorValue, browserActToolName)
	}
	return browserstation.Request{
		Requester: requesterKeyOf(request.Context),
		Kind:      kind,
		Commands:  input.Commands,
		Files:     request.Transport.OpenedFiles,
	}, ""
}

func (service Service) carryingItsAttachments(ctx context.Context, request capabilities.ToolInvokeRequest) (capabilities.ToolInvokeRequest, error) {
	opened, errorValue := service.openedAttachments(ctx, request)
	request.Transport.OpenedFiles = opened
	return request, errorValue
}

func attachmentNotCarriedResponse(toolName string, errorValue error) capabilities.ToolInvokeResponse {
	response := deviceBrowserFailedResponse(toolName, "nothing was run, because a file named in attachments could not be read: "+errorValue.Error())
	response.ErrorCode = failureCodeOf(errorValue)
	return response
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
