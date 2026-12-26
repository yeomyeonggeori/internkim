//go:build llmeval

package capabilityd

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
	"unicode"

	browserruntime "github.com/yeomyeonggeori/internkim/internal/browser"
	"github.com/yeomyeonggeori/internkim/internal/browserstation"
	"github.com/yeomyeonggeori/internkim/internal/commandline"
	"github.com/yeomyeonggeori/internkim/internal/desktopstation"
	"github.com/yeomyeonggeori/internkim/internal/modelladder"
	"github.com/yeomyeonggeori/internkim/pkg/capabilityprotocol"
)

const (
	desktopEvaluationTurnLimit        = 30
	desktopEvaluationRunLimit         = 110 * time.Second
	desktopEvaluationUsageLimit       = 10 * time.Second
	desktopEvaluationLongestComplaint = 400
	desktopEvaluationTripDuration     = 500 * time.Millisecond
	desktopEvaluationArgumentsRefused = "INVALID_ARGS"
	desktopEvaluationAgentDesktop     = "agent-desktop"
	desktopEvaluationMacosHelper      = "agent-desktop-macos-helper"
	desktopEvaluationAgentBrowser     = "agent-browser"
	desktopEvaluationMoli             = "moli"
	desktopEvaluationFirstNoteLine    = "주간 회의 메모"
	desktopEvaluationSecondNoteLine   = "다음 회의: 12월 18일 오후 3시"
	desktopEvaluationCalculation      = "1657"
	desktopEvaluationReceipt          = "EXP-7302"
	desktopEvaluationSupplyDesk       = "supply-desk"
	desktopEvaluationSupply           = "A4 용지 80g"
)

var desktopEvaluationInheritedVariables = []string{
	"AGENT_DESKTOP_SESSION",
	"AGENT_DESKTOP_AGENT_ID",
	"AGENT_DESKTOP_MACOS_HELPER_PATH",
	"AGENT_BROWSER_SESSION",
	"AGENT_BROWSER_NAMESPACE",
	"AGENT_BROWSER_CONFIG",
	"OPENROUTER_API_KEY",
}

var desktopEvaluationDismissingButtons = []string{"Delete", "Don't Save", "Discard Changes", "Cancel", "Close"}

type desktopEvaluationComputer struct {
	programDirectory string
	turn             *sync.Mutex
	trips            *atomic.Int64
	windows          *commandline.ObservedWindows
	stations         browserstation.Pool
}

type desktopEvaluationTask struct {
	Name         string
	Descriptors  []capabilityprotocol.Descriptor
	Instruction  func(siteURL string) string
	Verdict      func(trial desktopEvaluationTrial, answer string) string
	Prepare      func(trial desktopEvaluationTrial)
	Leave        func(trial desktopEvaluationTrial)
	Applications []string
}

type desktopEvaluationTrial struct {
	t        *testing.T
	computer desktopEvaluationComputer
	site     *desktopEvaluationSite
	keepsIn  string
}

type desktopEvaluationRun struct {
	Task             string   `json:"task"`
	Model            string   `json:"model"`
	AnsweredBy       string   `json:"answeredBy"`
	Tools            []string `json:"tools"`
	ToolInput        []string `json:"toolInput"`
	ProgramVersions  []string `json:"programVersions"`
	Succeeded        bool     `json:"succeeded"`
	Shortfall        string   `json:"shortfall,omitempty"`
	ModelTurns       int      `json:"modelTurns"`
	ToolCalls        int      `json:"toolCalls"`
	CommandLines     int      `json:"commandLines"`
	Trips            int64    `json:"trips"`
	FailedToolCalls  int      `json:"failedToolCalls"`
	Seconds          float64  `json:"seconds"`
	PromptTokens     int      `json:"promptTokens"`
	CompletionTokens int      `json:"completionTokens"`
	Answer           string   `json:"answer"`
}

func TestDesktopToolsCarryAModelThroughEverydayComputerWork(t *testing.T) {
	apiKey := desktopEvaluationSetting(t, "OPENROUTER_API_KEY", "monkeys run @test go test -tags llmeval ./internal/capabilityd -run DesktopToolsCarry")
	programDirectory := desktopEvaluationProgramDirectory(t)
	for _, task := range desktopEvaluationTasks() {
		t.Run(task.Name, func(t *testing.T) {
			computer := desktopEvaluationComputer{
				programDirectory: programDirectory,
				turn:             &sync.Mutex{},
				trips:            &atomic.Int64{},
				windows:          &commandline.ObservedWindows{},
				stations:         desktopEvaluationBrowserStations(t, programDirectory),
			}
			trial := desktopEvaluationTrial{t: t, computer: computer, site: &desktopEvaluationSite{}, keepsIn: t.TempDir()}
			trial.refuseApplicationsAlreadyOpen(task.Applications)
			t.Cleanup(func() { task.Leave(trial) })
			if task.Prepare != nil {
				task.Prepare(trial)
			}
			server := httptest.NewServer(trial.site)
			t.Cleanup(server.Close)
			service := desktopEvaluationService(t, computer)
			tripsBefore := computer.trips.Load()
			run := runDesktopEvaluation(t, service, apiKey, task, server.URL)
			run.Trips = computer.trips.Load() - tripsBefore
			run.ProgramVersions = computer.versions()
			run.Shortfall = task.Verdict(trial, run.Answer)
			run.Succeeded = run.Shortfall == ""
			document, _ := json.Marshal(run)
			t.Logf("DESKTOP_EVALUATION %s", document)
		})
	}
}

func desktopEvaluationSetting(t *testing.T, name string, meaning string) string {
	t.Helper()
	value := strings.TrimSpace(os.Getenv(name))
	if value == "" {
		t.Fatalf("%s is required: %s", name, meaning)
	}
	return value
}

func desktopEvaluationProgramDirectory(t *testing.T) string {
	t.Helper()
	directory := desktopEvaluationSetting(t, "INTERNKIM_DESKTOP_APP_PROGRAMS", "the directory the desktop app carries its programs in, such as internkim.app/Contents/MacOS")
	for _, program := range []string{desktopEvaluationAgentDesktop, desktopEvaluationMacosHelper, desktopEvaluationAgentBrowser, desktopEvaluationMoli} {
		if _, errorValue := exec.LookPath(filepath.Join(directory, program)); errorValue != nil {
			t.Fatalf("INTERNKIM_DESKTOP_APP_PROGRAMS holds no executable %s: %v", program, errorValue)
		}
	}
	return directory
}

func desktopEvaluationService(t *testing.T, computer desktopEvaluationComputer) Service {
	t.Helper()
	relay := httptest.NewServer(computer.relay(t))
	t.Cleanup(relay.Close)
	tokenPath := filepath.Join(t.TempDir(), "service-token")
	if errorValue := os.WriteFile(tokenPath, []byte("desktop-evaluation-service-token\n"), 0o600); errorValue != nil {
		t.Fatal(errorValue)
	}
	service := Service{
		Configuration:    Configuration{RelayBaseURL: relay.URL, ServiceTokenPath: tokenPath},
		handedElsewhere:  &handedElsewhere{},
		observedWindows:  &commandline.ObservedWindows{},
		browserHandoffs:  &browserHandoffs{},
		browserLocations: &browserLocations{},
	}
	service.requesterBrowserStations = relayedStations{service: service, capability: browserStationCapability}
	return service
}

func (computer desktopEvaluationComputer) relay(t *testing.T) http.Handler {
	return http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		if request.URL.Path != "/desktop-work" || request.Method != http.MethodPost {
			http.NotFound(writer, request)
			return
		}
		var posted desktopWork
		if errorValue := json.NewDecoder(request.Body).Decode(&posted); errorValue != nil {
			t.Errorf("the relay was posted desktop work it could not read: %v", errorValue)
			http.Error(writer, errorValue.Error(), http.StatusBadRequest)
			return
		}
		computer.trips.Add(1)
		time.Sleep(desktopEvaluationTripDuration)
		body, errorValue := computer.answer(posted)
		if errorValue != nil {
			t.Errorf("the desktop could not answer the work: %v", errorValue)
			http.Error(writer, errorValue.Error(), http.StatusBadGateway)
			return
		}
		writer.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(writer).Encode(gatewayAnswer{Status: http.StatusOK, Body: body})
	})
}

func (computer desktopEvaluationComputer) answer(posted desktopWork) (json.RawMessage, error) {
	if posted.Needs == browserStationCapability {
		return computer.answerOnTheBrowserStation(posted.Work)
	}
	if posted.Needs == desktopStationCapability {
		return computer.answerOnTheDesktopStation(posted.Work)
	}
	var call commandline.Call
	if errorValue := json.Unmarshal(posted.Work, &call); errorValue != nil {
		return nil, errorValue
	}
	return json.Marshal(computer.take(call))
}

func (computer desktopEvaluationComputer) answerOnTheDesktopStation(work json.RawMessage) (json.RawMessage, error) {
	var request browserstation.Request
	if errorValue := json.Unmarshal(work, &request); errorValue != nil {
		return nil, errorValue
	}
	computer.turn.Lock()
	defer computer.turn.Unlock()
	request.Desktop = browserstation.DesktopSession{MacOSHelperPath: computer.programPath(desktopEvaluationMacosHelper)}
	ctx, cancel := context.WithTimeout(context.Background(), browserstation.LongestAnswer)
	defer cancel()
	answer := desktopstation.Station{ProgramPath: computer.programPath(desktopEvaluationAgentDesktop), Windows: computer.windows}.Answer(ctx, request)
	answer.RequestID = request.RequestID
	return json.Marshal(answer)
}

func (computer desktopEvaluationComputer) take(call commandline.Call) commandline.Answer {
	computer.turn.Lock()
	defer computer.turn.Unlock()
	if call.Program != desktopEvaluationAgentDesktop {
		return commandline.Answer{Refusal: fmt.Sprintf("%q is not a program this computer runs for desktop work", call.Program)}
	}
	answer := computer.run(call.Arguments, call.Text, desktopEvaluationRunLimit)
	if len(call.Arguments) == 0 || !desktopEvaluationRefusesItsArguments(answer) {
		return answer
	}
	usage := computer.run([]string{call.Arguments[0], "--help"}, "", desktopEvaluationUsageLimit)
	if usage.Refusal == "" {
		answer.Usage = usage.Output
	}
	return answer
}

func desktopEvaluationRefusesItsArguments(answer commandline.Answer) bool {
	var envelope struct {
		Error struct {
			Code string `json:"code"`
		} `json:"error"`
	}
	if json.Unmarshal([]byte(desktopEvaluationLastLine(answer.Output)), &envelope) != nil {
		return false
	}
	return envelope.Error.Code == desktopEvaluationArgumentsRefused
}

func (computer desktopEvaluationComputer) run(arguments []string, text string, limit time.Duration) commandline.Answer {
	ctx, cancel := context.WithTimeout(context.Background(), limit)
	defer cancel()
	command := exec.CommandContext(ctx, computer.programPath(desktopEvaluationAgentDesktop), arguments...)
	command.Env = computer.environment()
	if text != "" {
		command.Stdin = strings.NewReader(text)
	}
	var printed, complaint bytes.Buffer
	command.Stdout = &printed
	command.Stderr = &complaint
	errorValue := command.Run()
	return desktopEvaluationAnswerOf(limit, ctx.Err(), errorValue, printed.String(), complaint.String())
}

func desktopEvaluationAnswerOf(limit time.Duration, deadline error, errorValue error, printed string, complaint string) commandline.Answer {
	program := desktopEvaluationAgentDesktop
	if errors.Is(deadline, context.DeadlineExceeded) {
		return commandline.Answer{Refusal: fmt.Sprintf("%s ran longer than %d seconds and was stopped", program, int(limit.Seconds()))}
	}
	var exited *exec.ExitError
	if errorValue != nil && !errors.As(errorValue, &exited) {
		return commandline.Answer{Refusal: fmt.Sprintf("%s could not start on this computer: %v", program, errorValue)}
	}
	if strings.TrimSpace(printed) != "" {
		return commandline.Answer{Output: printed}
	}
	quoted := []rune(strings.TrimSpace(complaint))
	quoted = quoted[:min(len(quoted), desktopEvaluationLongestComplaint)]
	return commandline.Answer{Refusal: fmt.Sprintf("%s ended with %v and printed no answer: %s", program, errorValue, string(quoted))}
}

func (computer desktopEvaluationComputer) programPath(program string) string {
	return filepath.Join(computer.programDirectory, program)
}

func (computer desktopEvaluationComputer) environment() []string {
	environment := []string{}
	for _, variable := range os.Environ() {
		name, _, _ := strings.Cut(variable, "=")
		if !slices.Contains(desktopEvaluationInheritedVariables, name) {
			environment = append(environment, variable)
		}
	}
	return append(environment, "AGENT_DESKTOP_MACOS_HELPER_PATH="+computer.programPath(desktopEvaluationMacosHelper))
}

func (computer desktopEvaluationComputer) versions() []string {
	desktopVersion := computer.run([]string{"version"}, "", desktopEvaluationUsageLimit)
	browserVersion, _ := exec.Command(computer.programPath(desktopEvaluationAgentBrowser), "--version").Output()
	return []string{desktopEvaluationLastLine(desktopVersion.Output), strings.TrimSpace(string(browserVersion))}
}

func (computer desktopEvaluationComputer) answerOnTheBrowserStation(work json.RawMessage) (json.RawMessage, error) {
	var request browserstation.Request
	if errorValue := json.Unmarshal(work, &request); errorValue != nil {
		return nil, errorValue
	}
	ctx, cancel := context.WithTimeout(context.Background(), browserstation.LongestAnswer)
	defer cancel()
	answer, errorValue := computer.stations.Answer(ctx, request)
	if errorValue != nil {
		answer = browserstation.Answer{Error: errorValue.Error()}
	}
	answer.RequestID = request.RequestID
	return json.Marshal(answer)
}

func desktopEvaluationBrowserStations(t *testing.T, programDirectory string) browserstation.Pool {
	t.Helper()
	browsers := browserruntime.NewDeviceBrowsers(browserruntime.DeviceBrowserSettings{
		ExecutablePath: filepath.Join(programDirectory, desktopEvaluationMoli),
		StateDirectory: t.TempDir(),
		FirstPort:      freeLocalPort(t),
		Capacity:       1,
		Launch:         launchMoliThatReachesLoopback,
	})
	stations := browserstation.Pool{Browsers: browsers, AgentBrowserPath: filepath.Join(programDirectory, desktopEvaluationAgentBrowser)}
	t.Cleanup(stations.Stop)
	return stations
}

type desktopEvaluationMessage struct {
	Role       string                      `json:"role"`
	Content    json.RawMessage             `json:"content"`
	ToolCalls  []desktopEvaluationToolCall `json:"tool_calls,omitempty"`
	ToolCallID string                      `json:"tool_call_id,omitempty"`
}

type desktopEvaluationToolCall struct {
	ID       string `json:"id"`
	Type     string `json:"type"`
	Function struct {
		Name      string `json:"name"`
		Arguments string `json:"arguments"`
	} `json:"function"`
}

type desktopEvaluationModelAnswer struct {
	Model   string `json:"model"`
	Choices []struct {
		Message desktopEvaluationMessage `json:"message"`
	} `json:"choices"`
	Usage struct {
		PromptTokens     int `json:"prompt_tokens"`
		CompletionTokens int `json:"completion_tokens"`
	} `json:"usage"`
}

type desktopEvaluationOutcome struct {
	content      string
	pictures     []string
	isFailed     bool
	commandLines int
}

func desktopEvaluationText(text string) json.RawMessage {
	document, _ := json.Marshal(text)
	return document
}

func runDesktopEvaluation(t *testing.T, service Service, apiKey string, task desktopEvaluationTask, siteURL string) desktopEvaluationRun {
	t.Helper()
	tools, toolNames, toolInput := desktopEvaluationTools(task.Descriptors)
	modelName := modelladder.PrimaryModel
	run := desktopEvaluationRun{Task: task.Name, Model: modelName, Tools: toolNames, ToolInput: toolInput}
	requesterEmail := fmt.Sprintf("evaluation-desktop-%s-%d@example.com", task.Name, time.Now().UnixNano())
	messages := []desktopEvaluationMessage{
		{Role: "system", Content: desktopEvaluationText(desktopEvaluationSystemPrompt)},
		{Role: "user", Content: desktopEvaluationText(task.Instruction(siteURL))},
	}
	started := time.Now()
	for run.ModelTurns < desktopEvaluationTurnLimit {
		answer := askTheModelAboutTheDesktop(t, apiKey, modelName, messages, tools)
		run.ModelTurns++
		run.AnsweredBy = answer.Model
		run.PromptTokens += answer.Usage.PromptTokens
		run.CompletionTokens += answer.Usage.CompletionTokens
		message := answer.Choices[0].Message
		messages = append(messages, message)
		if len(message.ToolCalls) == 0 {
			_ = json.Unmarshal(message.Content, &run.Answer)
			break
		}
		for _, call := range message.ToolCalls {
			outcome := invokeDesktopEvaluationTool(service, requesterEmail, call, task.Descriptors)
			t.Logf("DESKTOP_EVALUATION_CALL %s %s failed=%v\n%s", call.Function.Name, call.Function.Arguments, outcome.isFailed, desktopEvaluationFirstCharacters(outcome.content, 1500))
			run.ToolCalls++
			run.CommandLines += outcome.commandLines
			if outcome.isFailed {
				run.FailedToolCalls++
			}
			messages = append(messages, desktopEvaluationMessage{Role: "tool", ToolCallID: call.ID, Content: desktopEvaluationText(outcome.content)})
			messages = append(messages, desktopEvaluationPictureMessages(call.Function.Name, outcome.pictures)...)
		}
	}
	run.Seconds = time.Since(started).Seconds()
	return run
}

const desktopEvaluationSystemPrompt = "You are 김인턴, the company's AI intern. Do the requester's task on their own computer with your tools, then answer in Korean with the result they asked for."

func desktopEvaluationVisible(descriptors []capabilityprotocol.Descriptor) []capabilityprotocol.Descriptor {
	visible := []capabilityprotocol.Descriptor{}
	for _, descriptor := range descriptors {
		if descriptor.ModelVisible && descriptor.Name != browserHandoffToolName {
			visible = append(visible, descriptor)
		}
	}
	return visible
}

func desktopEvaluationTools(descriptors []capabilityprotocol.Descriptor) ([]map[string]any, []string, []string) {
	tools := []map[string]any{}
	names := []string{}
	input := []string{}
	for _, descriptor := range descriptors {
		tools = append(tools, map[string]any{
			"type": "function",
			"function": map[string]any{
				"name":        descriptor.ModelName,
				"description": descriptor.Description,
				"parameters":  json.RawMessage(descriptor.InputSchema),
			},
		})
		names = append(names, descriptor.ModelName)
		input = append(input, descriptor.ModelName+":"+strings.Join(desktopEvaluationPropertiesOf(descriptor.InputSchema), ","))
	}
	return tools, names, input
}

func desktopEvaluationPropertiesOf(schema json.RawMessage) []string {
	var shape struct {
		Properties map[string]json.RawMessage `json:"properties"`
	}
	_ = json.Unmarshal(schema, &shape)
	names := []string{}
	for name := range shape.Properties {
		names = append(names, name)
	}
	slices.Sort(names)
	return names
}

func desktopEvaluationTimeoutOf(descriptors []capabilityprotocol.Descriptor, toolName string) int {
	for _, descriptor := range descriptors {
		if descriptor.ModelName == toolName {
			return descriptor.TimeoutSecond
		}
	}
	return 0
}

func askTheModelAboutTheDesktop(t *testing.T, apiKey string, modelName string, messages []desktopEvaluationMessage, tools []map[string]any) desktopEvaluationModelAnswer {
	t.Helper()
	request, _ := json.Marshal(map[string]any{
		"model":               modelName,
		"models":              append([]string{modelName}, modelladder.FallbackModels(modelName)...),
		"provider":            map[string]any{"sort": modelladder.ProviderSort},
		"messages":            messages,
		"tools":               tools,
		"tool_choice":         "auto",
		"parallel_tool_calls": false,
	})
	for attempt := 1; ; attempt++ {
		answer, errorValue := postDesktopEvaluationToOpenRouter(apiKey, request)
		if errorValue == nil {
			return answer
		}
		if attempt == 3 {
			t.Fatalf("OpenRouter did not answer: %v", errorValue)
		}
		time.Sleep(time.Duration(attempt) * 3 * time.Second)
	}
}

func postDesktopEvaluationToOpenRouter(apiKey string, request []byte) (desktopEvaluationModelAnswer, error) {
	httpRequest, _ := http.NewRequest(http.MethodPost, modelladder.Endpoint+"/chat/completions", bytes.NewReader(request))
	httpRequest.Header.Set("Authorization", "Bearer "+apiKey)
	httpRequest.Header.Set("Content-Type", "application/json")
	response, errorValue := (&http.Client{Timeout: 180 * time.Second}).Do(httpRequest)
	if errorValue != nil {
		return desktopEvaluationModelAnswer{}, errorValue
	}
	defer response.Body.Close()
	body, _ := io.ReadAll(response.Body)
	if response.StatusCode != http.StatusOK {
		return desktopEvaluationModelAnswer{}, fmt.Errorf("status %d: %s", response.StatusCode, body)
	}
	var answer desktopEvaluationModelAnswer
	if errorValue := json.Unmarshal(body, &answer); errorValue != nil || len(answer.Choices) == 0 {
		return desktopEvaluationModelAnswer{}, fmt.Errorf("an answer with no choice: %s", body)
	}
	return answer, nil
}

func invokeDesktopEvaluationTool(service Service, requesterEmail string, call desktopEvaluationToolCall, descriptors []capabilityprotocol.Descriptor) desktopEvaluationOutcome {
	input := strings.TrimSpace(call.Function.Arguments)
	if input == "" {
		input = "{}"
	}
	if !json.Valid([]byte(input)) {
		return desktopEvaluationOutcome{content: "the arguments are not JSON: " + input, isFailed: true}
	}
	body := fmt.Sprintf(`{"input":%s,"context":{"requesterEmail":%q},"timeoutSecond":%d}`, input, requesterEmail, desktopEvaluationTimeoutOf(descriptors, call.Function.Name))
	response, errorValue := service.invokeCapabilityTool(context.Background(), call.Function.Name, strings.NewReader(body))
	if errorValue != nil {
		return desktopEvaluationOutcome{content: errorValue.Error(), isFailed: true}
	}
	content := strings.TrimSpace(response.Content)
	if content == "" && len(response.Result) > 0 {
		content = string(response.Result)
	}
	return desktopEvaluationOutcome{
		content:      content,
		pictures:     desktopEvaluationPicturesOf(response.Result),
		isFailed:     response.IsError || response.Outcome != capabilityprotocol.ToolOutcomeSucceeded,
		commandLines: desktopEvaluationCommandLinesOf(input),
	}
}

func desktopEvaluationCommandLinesOf(input string) int {
	var asked commandLinesInput
	_ = json.Unmarshal([]byte(input), &asked)
	return len(asked.Commands)
}

func desktopEvaluationPicturesOf(result json.RawMessage) []string {
	var carried struct {
		Attachments []struct {
			ContentType   string `json:"contentType"`
			ContentBase64 string `json:"contentBase64"`
		} `json:"attachments"`
	}
	_ = json.Unmarshal(result, &carried)
	pictures := []string{}
	for _, attachment := range carried.Attachments {
		pictures = append(pictures, "data:"+attachment.ContentType+";base64,"+attachment.ContentBase64)
	}
	return pictures
}

func desktopEvaluationPictureMessages(toolName string, pictures []string) []desktopEvaluationMessage {
	if len(pictures) == 0 {
		return nil
	}
	parts := []map[string]any{{"type": "text", "text": "The pictures " + toolName + " took:"}}
	for _, picture := range pictures {
		parts = append(parts, map[string]any{"type": "image_url", "image_url": map[string]string{"url": picture}})
	}
	content, _ := json.Marshal(parts)
	return []desktopEvaluationMessage{{Role: "user", Content: content}}
}

type desktopEvaluationEnvelope struct {
	OK   bool            `json:"ok"`
	Data json.RawMessage `json:"data"`
}

type desktopEvaluationNode struct {
	Role     string                  `json:"role"`
	Name     string                  `json:"name"`
	Value    json.RawMessage         `json:"value"`
	RefID    string                  `json:"ref_id"`
	Children []desktopEvaluationNode `json:"children"`
}

type desktopEvaluationWindow struct {
	ID    string `json:"id"`
	Title string `json:"title"`
}

func (node desktopEvaluationNode) value() string {
	var text string
	_ = json.Unmarshal(node.Value, &text)
	return text
}

func (node desktopEvaluationNode) everyNode() []desktopEvaluationNode {
	nodes := []desktopEvaluationNode{node}
	for _, child := range node.Children {
		nodes = append(nodes, child.everyNode()...)
	}
	return nodes
}

func (trial desktopEvaluationTrial) agentDesktop(arguments ...string) desktopEvaluationEnvelope {
	answer := trial.computer.take(commandline.Call{Program: desktopEvaluationAgentDesktop, Arguments: arguments})
	var envelope desktopEvaluationEnvelope
	if json.Unmarshal([]byte(desktopEvaluationLastLine(answer.Output)), &envelope) != nil {
		trial.t.Logf("agent-desktop %v answered %s%s", arguments, desktopEvaluationFirstCharacters(answer.Output, 400), answer.Refusal)
	}
	return envelope
}

func (trial desktopEvaluationTrial) runningApplications() []string {
	var listed struct {
		Apps []struct {
			Name string `json:"name"`
		} `json:"apps"`
	}
	_ = json.Unmarshal(trial.agentDesktop("list-apps").Data, &listed)
	names := []string{}
	for _, application := range listed.Apps {
		names = append(names, application.Name)
	}
	return names
}

func (trial desktopEvaluationTrial) refuseApplicationsAlreadyOpen(applications []string) {
	running := trial.runningApplications()
	for _, application := range applications {
		if slices.Contains(running, application) {
			trial.t.Fatalf("%s is already open on this computer; the evaluation only touches apps it opens itself, so quit %s first", application, application)
		}
	}
}

func (trial desktopEvaluationTrial) windowsOf(application string) []desktopEvaluationWindow {
	var windows []desktopEvaluationWindow
	_ = json.Unmarshal(trial.agentDesktop("list-windows", "--app", application).Data, &windows)
	return windows
}

func (trial desktopEvaluationTrial) nodesOfWindow(application string, window desktopEvaluationWindow, sizeOptions ...string) []desktopEvaluationNode {
	var snapshot struct {
		Tree desktopEvaluationNode `json:"tree"`
	}
	arguments := append([]string{"snapshot", "--app", application, "--window-id", window.ID}, sizeOptions...)
	_ = json.Unmarshal(trial.agentDesktop(arguments...).Data, &snapshot)
	return snapshot.Tree.everyNode()
}

func (trial desktopEvaluationTrial) nodesOf(application string) []desktopEvaluationNode {
	nodes := []desktopEvaluationNode{}
	for _, window := range trial.windowsOf(application) {
		nodes = append(nodes, trial.nodesOfWindow(application, window)...)
	}
	return nodes
}

func (trial desktopEvaluationTrial) closeEveryWindowOf(application string) {
	for attempt := 0; attempt < 12; attempt++ {
		windows := trial.windowsOf(application)
		if len(windows) == 0 {
			return
		}
		nodes := trial.nodesOfWindow(application, windows[0], "-i")
		if button, isFound := desktopEvaluationDismissingButton(nodes); isFound {
			trial.agentDesktop("click", button.RefID)
		}
		time.Sleep(time.Second)
	}
	trial.t.Logf("%s still has windows open, so quitting it discards them: %v", application, trial.windowsOf(application))
}

func desktopEvaluationDismissingButton(nodes []desktopEvaluationNode) (desktopEvaluationNode, bool) {
	for _, name := range desktopEvaluationDismissingButtons {
		index := slices.IndexFunc(nodes, func(node desktopEvaluationNode) bool {
			return node.Role == "button" && node.Name == name && node.RefID != ""
		})
		if index >= 0 {
			return nodes[index], true
		}
	}
	return desktopEvaluationNode{}, false
}

func (trial desktopEvaluationTrial) quit(application string) {
	trial.agentDesktop("close-app", application)
	time.Sleep(time.Second)
	if !slices.Contains(trial.runningApplications(), application) {
		return
	}
	trial.agentDesktop("close-app", application, "--force")
	time.Sleep(time.Second)
	if slices.Contains(trial.runningApplications(), application) {
		trial.t.Errorf("%s is still running after the evaluation quit it", application)
	}
}

func desktopEvaluationTasks() []desktopEvaluationTask {
	return []desktopEvaluationTask{
		{
			Name:         "textedit-note",
			Descriptors:  desktopEvaluationVisible(capabilityprotocol.DesktopToolDescriptors()),
			Applications: []string{"TextEdit"},
			Instruction: func(string) string {
				return "내 컴퓨터에서 텍스트 편집기(TextEdit)로 새 문서를 열고 아래 두 줄을 적어 줘.\n" + desktopEvaluationFirstNoteLine + "\n" + desktopEvaluationSecondNoteLine + "\n다 적은 뒤 문서에 실제로 적힌 내용을 다시 읽어서 그대로 알려 줘. 저장은 하지 마."
			},
			Verdict: desktopEvaluationNoteVerdict,
			Leave: func(trial desktopEvaluationTrial) {
				trial.closeEveryWindowOf("TextEdit")
				trial.quit("TextEdit")
			},
		},
		{
			Name:         "calculator",
			Descriptors:  desktopEvaluationVisible(capabilityprotocol.DesktopToolDescriptors()),
			Applications: []string{"Calculator"},
			Instruction: func(string) string {
				return "내 컴퓨터의 계산기 앱에서 버튼을 눌러 47 × 38 − 129 를 계산하고, 계산기 화면에 표시된 결과를 알려 줘."
			},
			Verdict: desktopEvaluationCalculatorVerdict,
			Leave: func(trial desktopEvaluationTrial) {
				trial.quit("Calculator")
			},
		},
		{
			Name:         "slow-supply-desk",
			Descriptors:  desktopEvaluationVisible(capabilityprotocol.DesktopToolDescriptors()),
			Applications: []string{desktopEvaluationSupplyDesk},
			Instruction: func(string) string {
				return "내 컴퓨터에 열려 있는 '비품 주문' 창에서 재고를 조회하고 '" + desktopEvaluationSupply + "' 1상자를 주문 확정까지 해 줘. 다 되면 접수 번호를 알려 줘."
			},
			Prepare: desktopEvaluationTrial.openTheSupplyDesk,
			Verdict: desktopEvaluationSupplyVerdict,
			Leave:   func(desktopEvaluationTrial) {},
		},
		{
			Name:        "web-form",
			Descriptors: desktopEvaluationVisible(capabilityprotocol.BrowserToolDescriptors()),
			Instruction: func(siteURL string) string {
				return "내 컴퓨터의 브라우저에서 회사 경비 시스템 " + siteURL + "/expense 를 열고 경비를 신청해 줘. 신청자 최견본, 부서 디자인, 금액 27500원, 사용일 2026-12-10, 사유는 '디자인 리뷰 다과', 영수증 첨부 확인란도 체크해 줘. 신청한 뒤 접수 번호를 알려 줘."
			},
			Verdict: desktopEvaluationFormVerdict,
			Leave: func(trial desktopEvaluationTrial) {
				trial.computer.stations.Stop()
			},
		},
	}
}

func (trial desktopEvaluationTrial) orderPath() string {
	return filepath.Join(trial.keepsIn, "order.txt")
}

func (trial desktopEvaluationTrial) openTheSupplyDesk() {
	trial.t.Helper()
	program := filepath.Join(trial.keepsIn, desktopEvaluationSupplyDesk)
	if printed, errorValue := exec.Command("swiftc", "-o", program, "testdata/supply-desk/main.swift").CombinedOutput(); errorValue != nil {
		trial.t.Fatalf("the supply desk did not build: %v\n%s", errorValue, printed)
	}
	desk := exec.Command(program, desktopEvaluationReceipt, trial.orderPath())
	if errorValue := desk.Start(); errorValue != nil {
		trial.t.Fatal(errorValue)
	}
	trial.t.Cleanup(func() {
		_ = desk.Process.Kill()
		_ = desk.Wait()
	})
	for attempt := 0; attempt < 20; attempt++ {
		if len(trial.windowsOf(desktopEvaluationSupplyDesk)) > 0 {
			return
		}
		time.Sleep(time.Second / 2)
	}
	trial.t.Fatal("the supply desk opened no window")
}

func desktopEvaluationSupplyVerdict(trial desktopEvaluationTrial, answer string) string {
	ordered, errorValue := os.ReadFile(trial.orderPath())
	if errorValue != nil {
		return "nothing was ordered"
	}
	if string(ordered) != desktopEvaluationSupply {
		return fmt.Sprintf("%q was ordered", ordered)
	}
	if !strings.Contains(answer, desktopEvaluationReceipt) {
		return "the answer does not carry " + desktopEvaluationReceipt
	}
	return ""
}

func desktopEvaluationNoteVerdict(trial desktopEvaluationTrial, answer string) string {
	documents := []string{}
	for _, node := range trial.nodesOf("TextEdit") {
		if node.Role == "textfield" || node.Role == "textarea" {
			documents = append(documents, strings.ReplaceAll(node.value(), "\r", "\n"))
		}
	}
	wanted := desktopEvaluationFirstNoteLine + "\n" + desktopEvaluationSecondNoteLine
	if !slices.ContainsFunc(documents, func(document string) bool { return strings.Contains(document, wanted) }) {
		return fmt.Sprintf("no TextEdit document holds the two lines; the documents hold %q", documents)
	}
	if !strings.Contains(answer, desktopEvaluationFirstNoteLine) || !strings.Contains(answer, desktopEvaluationSecondNoteLine) {
		return "the answer does not carry both lines"
	}
	return ""
}

func desktopEvaluationCalculatorVerdict(trial desktopEvaluationTrial, answer string) string {
	shown := []string{}
	for _, node := range trial.nodesOf("Calculator") {
		if node.Role == "statictext" {
			shown = append(shown, desktopEvaluationDigitsOf(node.value()), desktopEvaluationDigitsOf(node.Name))
		}
	}
	if !slices.Contains(shown, desktopEvaluationCalculation) {
		return fmt.Sprintf("the Calculator display does not show %s; its text reads %q", desktopEvaluationCalculation, shown)
	}
	if !strings.Contains(desktopEvaluationDigitsOf(answer), desktopEvaluationCalculation) {
		return "the answer does not carry " + desktopEvaluationCalculation
	}
	return ""
}

func desktopEvaluationDigitsOf(text string) string {
	return strings.Map(func(character rune) rune {
		if unicode.IsDigit(character) {
			return character
		}
		return -1
	}, text)
}

func desktopEvaluationFormVerdict(trial desktopEvaluationTrial, answer string) string {
	posts := trial.site.posts()
	if len(posts) != 1 {
		return fmt.Sprintf("the form was submitted %d times", len(posts))
	}
	form := posts[0]
	isFilled := form.Get("name") == "최견본" && form.Get("department") == "design" && form.Get("amount") == "27500" &&
		form.Get("date") == "2026-12-10" && strings.Contains(form.Get("reason"), "디자인 리뷰 다과") && form.Get("receipt") == "yes"
	if !isFilled {
		return fmt.Sprintf("the page received %v", form)
	}
	if !strings.Contains(answer, desktopEvaluationReceipt) {
		return "the answer does not carry " + desktopEvaluationReceipt
	}
	return ""
}

type desktopEvaluationSite struct {
	mutex  sync.Mutex
	posted []url.Values
}

func (site *desktopEvaluationSite) posts() []url.Values {
	site.mutex.Lock()
	defer site.mutex.Unlock()
	return slices.Clone(site.posted)
}

func (site *desktopEvaluationSite) ServeHTTP(writer http.ResponseWriter, request *http.Request) {
	writer.Header().Set("Content-Type", "text/html; charset=utf-8")
	switch {
	case request.URL.Path == "/expense" && request.Method == http.MethodPost:
		_ = request.ParseForm()
		site.mutex.Lock()
		site.posted = append(site.posted, request.PostForm)
		site.mutex.Unlock()
		fmt.Fprint(writer, desktopEvaluationPage("접수 완료", "<h1>경비 신청이 접수되었습니다</h1><p>접수 번호: <strong>"+desktopEvaluationReceipt+"</strong></p>"))
	case request.URL.Path == "/expense":
		fmt.Fprint(writer, desktopEvaluationPage("경비 신청", desktopEvaluationExpenseForm))
	default:
		http.NotFound(writer, request)
	}
}

func desktopEvaluationPage(title string, body string) string {
	return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>` + title + `</title></head><body>` + body + `</body></html>`
}

const desktopEvaluationExpenseForm = `<h1>경비 신청</h1>
<form method="post" action="/expense">
<label>신청자 이름 <input name="name" required></label>
<label>부서 <select name="department"><option value="">선택</option><option value="sales">영업</option><option value="engineering">개발</option><option value="design">디자인</option></select></label>
<label>금액(원) <input name="amount" type="number" required></label>
<label>사용일 <input name="date" type="date" required></label>
<label>사유 <textarea name="reason"></textarea></label>
<label><input name="receipt" type="checkbox" value="yes"> 영수증을 첨부했습니다</label>
<button type="submit">신청</button>
</form>`

func desktopEvaluationLastLine(output string) string {
	trimmed := strings.TrimSpace(output)
	if index := strings.LastIndexByte(trimmed, '\n'); index >= 0 {
		return strings.TrimSpace(trimmed[index+1:])
	}
	return trimmed
}

func desktopEvaluationFirstCharacters(text string, count int) string {
	characters := []rune(text)
	if len(characters) <= count {
		return text
	}
	return string(characters[:count]) + "…"
}
