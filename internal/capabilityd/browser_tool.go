package capabilityd

import (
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
	"github.com/yeomyeonggeori/internkim/internal/capabilities"
	"github.com/yeomyeonggeori/internkim/internal/workqueue"
)

func (service Service) invokeDeviceBrowserTool(ctx context.Context, request capabilities.ToolInvokeRequest) (capabilities.ToolInvokeResponse, error) {
	if refusal, isRefused := service.refusalOfAnUnapprovedResend(ctx, request); isRefused {
		return refusal, nil
	}
	requester := strings.ToLower(request.Context.RequesterEmail)
	if service.browserHandoffs.isHandedOver(requester) {
		return service.handedOverResponse(request.ToolName, requester), nil
	}
	if service.handedElsewhere.has(requester) {
		if answer, isAnswered, errorValue := service.putInTheQueue(ctx, request, requester); isAnswered {
			return answer, errorValue
		}
		service.handedElsewhere.forget(requester)
	}
	answer, errorValue := service.runBrowserToolHere(ctx, request)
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
	browserRuntime, errorValue := service.deviceBrowserRuntime(ctx, request.Context)
	if errorValue != nil {
		return capabilities.ToolInvokeResponse{}, errorValue
	}
	return service.runGuardedBrowserCall(ctx, browserRuntime, request)
}

func (service Service) deviceBrowserRuntime(ctx context.Context, requestContext capabilities.ToolInvokeContext) (browserruntime.AgentBrowserRuntime, error) {
	if service.DeviceBrowsers == nil {
		return browserruntime.AgentBrowserRuntime{}, errors.New("capabilityd runs no device browsers")
	}
	browser, errorValue := service.DeviceBrowsers.BrowserFor(ctx, requestContext.RequesterEmail)
	if errorValue != nil {
		return browserruntime.AgentBrowserRuntime{}, errorValue
	}
	return browserruntime.AgentBrowserRuntime{
		CommandPath: service.Configuration.WithDefaults().AgentBrowserPath,
		CDPURL:      browser.DevtoolsURL,
		SessionName: browser.SessionName,
		Runner:      service.browserCommandRunner(),
	}, nil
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
	service := Service{Configuration: configuration, DeviceBrowsers: configuration.newDeviceBrowsers(), browserRequestGuards: &browserRequestGuards{}, keptRequestBodies: &keptRequestBodies{}, browserHandoffs: &browserHandoffs{}}
	go service.DeviceBrowsers.KeepTidy(ctx)
	return service
}
