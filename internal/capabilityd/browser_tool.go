package capabilityd

import (
	"cmp"
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"os"
	"strings"

	browserruntime "github.com/yeomyeonggeori/internkim/internal/browser"
	"github.com/yeomyeonggeori/internkim/internal/browserstation"
	"github.com/yeomyeonggeori/internkim/internal/capabilities"
	"github.com/yeomyeonggeori/internkim/internal/commandline"
	"github.com/yeomyeonggeori/internkim/internal/workqueue"
)

func (service Service) invokeDeviceBrowserTool(ctx context.Context, request capabilities.ToolInvokeRequest) (capabilities.ToolInvokeResponse, error) {
	response, placement, errorValue := service.answerBrowserCall(ctx, request)
	if errorValue != nil {
		return response, errorValue
	}
	return placement.on(response), nil
}

func (service Service) answerBrowserCall(ctx context.Context, request capabilities.ToolInvokeRequest) (capabilities.ToolInvokeResponse, browserPlacement, error) {
	requester := requesterKeyOf(request.Context)
	recorded, isRecorded := service.browserLocations.placeOf(requester)
	asRecorded := browserPlacement{place: cmp.Or(recorded, commandline.TheCompanyComputer)}
	if refusal, isRefused := service.refusalOfAnUnapprovedResend(ctx, request); isRefused {
		return refusal, asRecorded, nil
	}
	if service.browserHandoffs.isHandedOver(requester) {
		return service.handedOverResponse(request.ToolName, requester), browserPlacement{place: handoffPlace}, nil
	}
	call, refusal := service.browserCallOf(request)
	if refusal != "" {
		return deviceBrowserFailedResponse(request.ToolName, refusal), asRecorded, nil
	}
	if len(call.station.Resend) > 0 {
		return service.resendWhereItWasHeld(ctx, request, call)
	}
	if !isRecorded || recorded == commandline.TheRequestersComputer {
		if response, isTaken, errorValue := service.answerOnTheRequestersComputer(ctx, request, call); isTaken {
			return response, browserPlacement{place: commandline.TheRequestersComputer}, errorValue
		}
	}
	response, errorValue := service.answerOnTheCompanyComputer(ctx, request, call)
	return response, browserPlacement{place: commandline.TheCompanyComputer, movedFrom: recorded}, errorValue
}

func (service Service) resendWhereItWasHeld(ctx context.Context, request capabilities.ToolInvokeRequest, call browserCall) (capabilities.ToolInvokeResponse, browserPlacement, error) {
	placement := browserPlacement{place: call.place}
	if call.place != commandline.TheRequestersComputer {
		response, errorValue := service.answerOnTheCompanyComputer(ctx, request, call)
		return response, placement, errorValue
	}
	response, isTaken, errorValue := service.answerOnTheRequestersComputer(ctx, request, call)
	if !isTaken {
		return deviceBrowserFailedResponse(request.ToolName, "the approved request was not sent: the browser that held it runs on the requester's computer, which is not taking browser work now"), placement, nil
	}
	return response, placement, errorValue
}

func (service Service) answerOnTheRequestersComputer(ctx context.Context, request capabilities.ToolInvokeRequest, call browserCall) (capabilities.ToolInvokeResponse, bool, error) {
	if service.requesterBrowserStations == nil || call.station.Requester == "" {
		return capabilities.ToolInvokeResponse{}, false, nil
	}
	answer, errorValue := service.requesterBrowserStations.Answer(ctx, call.station)
	if isDesktopWorkNotRun(errorValue) {
		return capabilities.ToolInvokeResponse{}, false, nil
	}
	service.browserLocations.record(call.station.Requester, commandline.TheRequestersComputer)
	if errorValue != nil {
		return deviceBrowserFailedResponse(request.ToolName, errorValue.Error()+"; read the page there before acting again"), true, nil
	}
	call.place = commandline.TheRequestersComputer
	response, errorValue := service.browserResponse(request, call, answer)
	return response, true, errorValue
}

func (service Service) answerOnTheCompanyComputer(ctx context.Context, request capabilities.ToolInvokeRequest, call browserCall) (capabilities.ToolInvokeResponse, error) {
	response, errorValue := service.runOnACompanyComputer(ctx, request, call)
	if errorValue == nil {
		service.browserLocations.record(call.station.Requester, commandline.TheCompanyComputer)
	}
	return response, errorValue
}

func (service Service) runOnACompanyComputer(ctx context.Context, request capabilities.ToolInvokeRequest, call browserCall) (capabilities.ToolInvokeResponse, error) {
	requester := call.station.Requester
	if service.handedElsewhere.has(requester) {
		if answer, isAnswered, errorValue := service.putInTheQueue(ctx, request, requester); isAnswered {
			return answer, errorValue
		}
		service.handedElsewhere.forget(requester)
	}
	answer, errorValue := service.answerHere(ctx, request, call)
	if !errors.Is(errorValue, browserruntime.ErrDeviceBrowsersFull) {
		return answer, errorValue
	}
	if queued, isAnswered, queueError := service.putInTheQueue(ctx, request, requester); isAnswered {
		return queued, queueError
	}
	return service.deviceBrowsersFullResponse(request.ToolName), nil
}

func (service Service) putInTheQueue(ctx context.Context, request capabilities.ToolInvokeRequest, requester string) (capabilities.ToolInvokeResponse, bool, error) {
	configuration := service.Configuration.WithDefaults()
	address, isServing := workqueue.Read(configuration.WorkQueuePath)
	if !isServing {
		return capabilities.ToolInvokeResponse{}, false, nil
	}
	work, errorValue := json.Marshal(request)
	if errorValue != nil {
		return capabilities.ToolInvokeResponse{}, true, errorValue
	}
	queue := workqueue.Queue{HTTPClient: service.HTTPClient, Token: func() (string, error) { return readTrimmedFile(configuration.HostSessionPath) }}
	answer, errorValue := queue.Post(ctx, address, newWorkID(), "browser:"+requester, work)
	if errors.Is(errorValue, workqueue.ErrNoBoxHadRoom) {
		return capabilities.ToolInvokeResponse{}, false, nil
	}
	if errorValue != nil {
		log.Printf("tool.browser.queue_unreachable: %v; this box answers the browser call itself", errorValue)
		return capabilities.ToolInvokeResponse{}, false, nil
	}
	var response capabilities.ToolInvokeResponse
	if errorValue := json.Unmarshal(answer, &response); errorValue != nil {
		return capabilities.ToolInvokeResponse{}, true, fmt.Errorf("the browser answer from the company queue: %w", errorValue)
	}
	service.handedElsewhere.remember(requester)
	return response, true, nil
}

func readTrimmedFile(path string) (string, error) {
	document, errorValue := os.ReadFile(path)
	return strings.TrimSpace(string(document)), errorValue
}

func newWorkID() string {
	identifier := make([]byte, 16)
	rand.Read(identifier)
	return hex.EncodeToString(identifier)
}

func (service Service) InvokeLocalDeviceBrowserTool(ctx context.Context, request capabilities.ToolInvokeRequest) (capabilities.ToolInvokeResponse, error) {
	answer, errorValue := service.runBrowserToolHere(ctx, request)
	if errors.Is(errorValue, browserruntime.ErrDeviceBrowsersFull) {
		return service.deviceBrowsersFullResponse(request.ToolName), nil
	}
	return answer, errorValue
}

func (service Service) runBrowserToolHere(ctx context.Context, request capabilities.ToolInvokeRequest) (capabilities.ToolInvokeResponse, error) {
	call, refusal := service.browserCallOf(request)
	if refusal != "" {
		return deviceBrowserFailedResponse(request.ToolName, refusal), nil
	}
	return service.answerHere(ctx, request, call)
}

func (service Service) answerHere(ctx context.Context, request capabilities.ToolInvokeRequest, call browserCall) (capabilities.ToolInvokeResponse, error) {
	answer, errorValue := service.companyStations().Answer(ctx, call.station)
	if errorValue != nil {
		return capabilities.ToolInvokeResponse{}, errorValue
	}
	call.place = commandline.TheCompanyComputer
	return service.browserResponse(request, call, answer)
}

func (configuration Configuration) newDeviceBrowsers() *browserruntime.DeviceBrowsers {
	return browserruntime.NewDeviceBrowsers(browserruntime.DeviceBrowserSettings{
		ExecutablePath: configuration.DeviceBrowserExecutablePath,
		StateDirectory: configuration.DeviceBrowserStateDirectory,
		FirstPort:      configuration.DeviceBrowserFirstPort,
		Capacity:       configuration.DeviceBrowserCapacity,
		UserName:       configuration.DeviceBrowserUserName,
	})
}

func (service Service) deviceBrowsersFullResponse(toolName string) capabilities.ToolInvokeResponse {
	capacity := service.Configuration.WithDefaults().DeviceBrowserCapacity
	return deviceBrowserFailedResponse(toolName, fmt.Sprintf(
		"all %d device browsers are in use by other people right now; tell the requester the browser is busy and try again in a few minutes", capacity))
}

func deviceBrowserFailedResponse(toolName string, message string) capabilities.ToolInvokeResponse {
	return commandFailedResponse(toolName, browserProvider, message)
}

func (service Service) browserCommandRunner() browserruntime.CommandRunner {
	if service.RunCommand == nil {
		return nil
	}
	return serviceBrowserCommandRunner{RunCommand: service.RunCommand}
}

type serviceBrowserCommandRunner struct {
	RunCommand func(context.Context, string, []string, []byte) ([]byte, error)
}

func (runner serviceBrowserCommandRunner) Run(ctx context.Context, commandPath string, arguments []string) ([]byte, error) {
	return runner.RunCommand(ctx, commandPath, arguments, nil)
}

func NewBrowserWorker(ctx context.Context, configuration Configuration) Service {
	configuration = configuration.WithDefaults()
	service := Service{Configuration: configuration, DeviceBrowsers: configuration.newDeviceBrowsers(), browserRequestGuards: &browserstation.RequestGuards{}, keptRequestBodies: &keptRequestBodies{}, browserHandoffs: &browserHandoffs{}}
	go service.DeviceBrowsers.KeepTidy(ctx)
	return service
}
