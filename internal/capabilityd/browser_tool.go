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
	"github.com/yeomyeonggeori/internkim/internal/workqueue"
)

func (service Service) invokeDeviceBrowserTool(ctx context.Context, request capabilities.ToolInvokeRequest) (capabilities.ToolInvokeResponse, error) {
	requester := requesterKeyOf(request.Context)
	if taken, isUntold := service.browserHandoffs.untoldTakeover(requester); isUntold {
		return service.answerOnceHandedBack(ctx, request, taken, ""), nil
	}
	response, placement, errorValue := service.answerBrowserCall(ctx, request)
	if errorValue != nil {
		return response, errorValue
	}
	taken, isUntold := service.browserHandoffs.untoldTakeover(requester)
	if isUntold && response.Outcome == capabilities.ToolOutcomeFailed {
		return service.answerOnceHandedBack(ctx, request, taken, response.Content), nil
	}
	return placement.on(response), nil
}

func (service Service) answerBrowserCall(ctx context.Context, request capabilities.ToolInvokeRequest) (capabilities.ToolInvokeResponse, browserPlacement, error) {
	requester := requesterKeyOf(request.Context)
	if handoff, isOpen := service.browserHandoffs.openFor(requester); isOpen {
		return handedOverResponse(request.ToolName, handoff), browserPlacement{place: handoff.place}, nil
	}
	location, _ := service.browserLocations.locationOf(requester)
	unmoved := browserPlacement{place: cmp.Or(location.place, theCompanyComputer)}
	request, errorValue := service.carryingItsAttachments(ctx, request)
	if errorValue != nil {
		return attachmentNotCarriedResponse(request.ToolName, errorValue), unmoved, nil
	}
	call, refusal := browserCallOf(request)
	if refusal != "" {
		return deviceBrowserFailedResponse(request.ToolName, refusal), unmoved, nil
	}
	if location.place == theCompanyComputer && (location.isPinned || !opensAnAddressFirst(call)) {
		response, errorValue := service.answerOnTheCompanyComputer(ctx, request, call)
		return response, browserPlacement{place: theCompanyComputer}, errorValue
	}
	if response, isThere, errorValue := service.answerOnTheRequestersComputer(ctx, request.ToolName, call); isThere {
		return response, browserPlacement{place: theRequestersComputer, movedFrom: location.place}, errorValue
	}
	if location.place == theRequestersComputer && !opensAnAddressFirst(call) {
		service.browserLocations.forget(requester)
		return deviceBrowserFailedResponse(request.ToolName, pageOutOfReachMessage), browserPlacement{place: theRequestersComputer}, nil
	}
	response, errorValue := service.answerOnTheCompanyComputer(ctx, request, call)
	return response, browserPlacement{place: theCompanyComputer, movedFrom: location.place}, errorValue
}

const pageOutOfReachMessage = "the page is open on the requester's computer, which is not connected now, so nothing was done in it. " +
	"Open the address again to go on in the company computer's browser, where sign-ins made on the requester's computer are not."

const appTooOldForTheCommandMessage = "nothing was run: the internkim app on the requester's computer is older than this command and has to be updated there. Its answer was: "

func opensAnAddressFirst(call browserstation.Request) bool {
	return len(call.Commands) > 0 && len(call.Commands[0]) > 0 && call.Commands[0][0] == "open"
}

func (service Service) answerOnTheRequestersComputer(ctx context.Context, toolName string, call browserstation.Request) (capabilities.ToolInvokeResponse, bool, error) {
	if call.Requester == "" {
		return capabilities.ToolInvokeResponse{}, false, nil
	}
	answer, errorValue := service.stationsAt(theRequestersComputer).Answer(ctx, call)
	if isTheRequestersComputerAway(errorValue) {
		log.Printf("tool.browser.requesters_computer_away: %v", errorValue)
		return capabilities.ToolInvokeResponse{}, false, nil
	}
	if isCertainlyNotRun(errorValue) {
		return deviceBrowserFailedResponse(toolName, errorValue.Error()), true, nil
	}
	service.browserLocations.record(call.Requester, theRequestersComputer)
	if errorValue != nil {
		return deviceBrowserFailedResponse(toolName, errorValue.Error()+"; read the page there before acting again"), true, nil
	}
	if answer.Refusal != "" {
		return deviceBrowserFailedResponse(toolName, appTooOldForTheCommandMessage+answer.Refusal), true, nil
	}
	response, errorValue := browserResponse(toolName, answer)
	return response, true, errorValue
}

func (service Service) answerOnTheCompanyComputer(ctx context.Context, request capabilities.ToolInvokeRequest, call browserstation.Request) (capabilities.ToolInvokeResponse, error) {
	response, errorValue := service.runOnACompanyComputer(ctx, request, call)
	if errorValue == nil {
		service.browserLocations.record(call.Requester, theCompanyComputer)
	}
	return response, errorValue
}

func (service Service) runOnACompanyComputer(ctx context.Context, request capabilities.ToolInvokeRequest, call browserstation.Request) (capabilities.ToolInvokeResponse, error) {
	requester := call.Requester
	if service.handedElsewhere.has(requester) {
		if answer, isAnswered, errorValue := service.putInTheQueue(ctx, request, requester); isAnswered {
			return answer, errorValue
		}
		service.handedElsewhere.forget(requester)
	}
	answer, errorValue := service.answerHere(ctx, request.ToolName, call)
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

func requesterKeyOf(toolContext capabilities.ToolInvokeContext) string {
	return strings.ToLower(strings.TrimSpace(toolContext.RequesterEmail))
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
	call, refusal := browserCallOf(request)
	if refusal != "" {
		return deviceBrowserFailedResponse(request.ToolName, refusal), nil
	}
	return service.answerHere(ctx, request.ToolName, call)
}

func (service Service) answerHere(ctx context.Context, toolName string, call browserstation.Request) (capabilities.ToolInvokeResponse, error) {
	answering, stopAnswering := context.WithTimeout(ctx, browserstation.LongestAnswer)
	defer stopAnswering()
	answer, errorValue := service.companyStations().Answer(answering, call)
	if errorValue != nil {
		return capabilities.ToolInvokeResponse{}, errorValue
	}
	return browserResponse(toolName, answer)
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
	RunCommand func(ctx context.Context, executable string, arguments []string, environment []string, input []byte) ([]byte, error)
}

func (runner serviceBrowserCommandRunner) Run(ctx context.Context, commandPath string, arguments []string, environment []string) ([]byte, error) {
	return runner.RunCommand(ctx, commandPath, arguments, environment, nil)
}

func NewBrowserWorker(ctx context.Context, configuration Configuration) Service {
	configuration = configuration.WithDefaults()
	service := Service{Configuration: configuration, DeviceBrowsers: configuration.newDeviceBrowsers(), browserHandoffs: &browserHandoffs{}}
	go service.DeviceBrowsers.KeepTidy(ctx)
	return service
}
