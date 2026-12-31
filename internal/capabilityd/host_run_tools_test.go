package capabilityd

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"slices"
	"strings"
	"testing"

	"github.com/yeomyeonggeori/blueprotocol/agentcontract"
	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

type admindRunsForTest struct {
	answers map[string]string
	refuses map[string]int
	reached []string
	bodies  map[string]string
}

func (admind *admindRunsForTest) service(t *testing.T) Service {
	t.Helper()
	admind.bodies = map[string]string{}
	socketPath := admindOnASocket(t, http.HandlerFunc(func(responseWriter http.ResponseWriter, request *http.Request) {
		body, _ := io.ReadAll(request.Body)
		admind.reached = append(admind.reached, request.URL.RequestURI())
		admind.bodies[request.URL.Path] = string(body)
		if request.Header.Get(admindRequesterEmailHeader) != "member@example.com" {
			t.Errorf("%s was asked as %q", request.URL.Path, request.Header.Get(admindRequesterEmailHeader))
		}
		if status := admind.refuses[request.URL.Path]; status != 0 {
			http.Error(responseWriter, admind.answers[request.URL.Path], status)
			return
		}
		responseWriter.Header().Set("Content-Type", "application/json")
		_, _ = io.WriteString(responseWriter, admind.answers[request.URL.Path])
	}))
	return Service{Configuration: Configuration{AdmindSocketPath: socketPath}}
}

const (
	theHeldDeletion = `{"isAwaiting":true,"toolName":"task_delete","sideEffectClass":"destructive","holdID":"hold-1"}`
	anApproval      = `{"taskRunID":"run-1","holdID":"hold-1","decision":"approve"}`
	aRejection      = `{"taskRunID":"run-1","holdID":"hold-1","decision":"reject"}`
)

const (
	aRunHoldingACall = `{"taskRunID":"run-1","status":"waiting_approval","requesterPersonID":"person-1","isContentWithheld":false,"createdAt":"2026-12-30T01:00:00Z","updatedAt":"2026-12-30T10:00:05.25+09:00","heldCall":{"holdID":"hold-1","toolName":"task_delete","question":"지울까요?","permission":"delete","offersChoices":false,"input":"{\"taskHint\":\"지난 보고서\"}"},"isOwn":true,"toolCalls":[{"toolName":"task_search","status":"succeeded","startedAt":"2026-12-30T01:00:01Z","endedAt":"2026-12-30T01:00:02Z"}],"contentReaders":[],"canAskForContent":false}`
	aRunPage         = `{"runs":[{"taskRunID":"run-1","status":"waiting_approval","requesterPersonID":"person-1","isContentWithheld":false,"createdAt":"2026-12-30T01:00:00Z","updatedAt":"2026-12-30T01:00:05Z","heldCall":{"holdID":"hold-1","toolName":"task_delete","question":"지울까요?","permission":"delete","offersChoices":false}}],"totalCount":1}`
)

func answeringAHeldCallAndItsApproval(request *http.Request) (int, string) {
	if request.URL.Path == hostRunHeldCallAdmindPath {
		return http.StatusOK, theHeldDeletion
	}
	return http.StatusOK, `{"taskRunID":"run-1","status":"running"}`
}

func asTheRequesterWhoMayDelete(request capabilities.ToolInvokeRequest) capabilities.ToolInvokeRequest {
	request.Context.OrderedBy = capabilities.OrderedByRequester
	request.Actor.Scopes = []string{capabilities.PublicPermissionDelete}
	return request
}

func admindHoldingADeletion() *admindRunsForTest {
	return &admindRunsForTest{answers: map[string]string{
		hostRunHeldCallAdmindPath: theHeldDeletion,
		hostRunApproveAdmindPath:  `{"taskRunID":"run-1","status":"running"}`,
	}}
}

func answerAsTheRequester(input string, permission string) capabilities.ToolInvokeRequest {
	request := recordRequestOf(hostRunApproveToolName, input)
	request.Context.OrderedBy = capabilities.OrderedByRequester
	request.Actor.Scopes = []string{permission}
	return request
}

func requireNothingWasDecided(t *testing.T, admind *admindRunsForTest) {
	t.Helper()
	if slices.Contains(admind.reached, hostRunApproveAdmindPath) {
		t.Fatalf("the refused answer reached the run: %v", admind.reached)
	}
}

func TestTheAgentNeverAnswersItsOwnQuestion(t *testing.T) {
	for _, orderedBy := range []string{"", capabilities.OrderedByHold, capabilities.OrderedByCompany} {
		admind := admindHoldingADeletion()
		request := answerAsTheRequester(anApproval, capabilities.PublicPermissionDelete)
		request.Context.OrderedBy = orderedBy

		answer, errorValue := admind.service(t).invokeHostRunApproveTool(context.Background(), request)

		if errorValue != nil || answer.Outcome != capabilities.ToolOutcomeDenied {
			t.Fatalf("a call ordered by %q answered %+v (%v)", orderedBy, answer, errorValue)
		}
		requireNothingWasDecided(t, admind)
	}
}

func TestAnAnswerTakesThePermissionOfTheCallItCarriesOut(t *testing.T) {
	for _, input := range []string{anApproval, aRejection} {
		admind := admindHoldingADeletion()

		answer, errorValue := admind.service(t).invokeHostRunApproveTool(context.Background(), answerAsTheRequester(input, capabilities.PublicPermissionWrite))

		if errorValue != nil || answer.Outcome != capabilities.ToolOutcomeDenied || !strings.Contains(answer.Message, "delete permission") {
			t.Fatalf("a token that may only write answered %s with %+v (%v)", input, answer, errorValue)
		}
		requireNothingWasDecided(t, admind)
	}
}

func TestTheRequesterAnswersTheCallTheyRead(t *testing.T) {
	admind := admindHoldingADeletion()

	answer, errorValue := admind.service(t).invokeHostRunApproveTool(context.Background(), answerAsTheRequester(anApproval, capabilities.PublicPermissionDelete))

	if errorValue != nil || answer.Outcome != capabilities.ToolOutcomeSucceeded || admind.bodies[hostRunApproveAdmindPath] != anApproval {
		t.Fatalf("the approval answered %+v (%v) and carried %q", answer, errorValue, admind.bodies[hostRunApproveAdmindPath])
	}
}

func TestSomebodyElsesHeldCallIsNotTheCallersToAnswer(t *testing.T) {
	admind := admindHoldingADeletion()
	admind.answers[hostRunHeldCallAdmindPath] = `{"isAwaiting":false}`
	admind.answers[hostRunApproveAdmindPath] = "only the person who asked for this call may approve or reject it"
	admind.refuses = map[string]int{hostRunApproveAdmindPath: http.StatusForbidden}

	answer, errorValue := admind.service(t).invokeHostRunApproveTool(context.Background(), answerAsTheRequester(anApproval, capabilities.PublicPermissionDelete))

	if errorValue != nil || answer.Outcome != capabilities.ToolOutcomeDenied || !strings.Contains(answer.Message, "only the person who asked") {
		t.Fatalf("a colleague's answer came back as %+v (%v)", answer, errorValue)
	}
}

func TestAnAnswerNamesTheCallItWasReadFor(t *testing.T) {
	for _, input := range []string{`{"taskRunID":"run-1","decision":"approve"}`, `{"holdID":"hold-1","decision":"approve"}`, ""} {
		admind := admindHoldingADeletion()
		answer, errorValue := admind.service(t).invokeHostRunApproveTool(context.Background(), answerAsTheRequester(input, capabilities.PublicPermissionDelete))
		if errorValue != nil || answer.Outcome != capabilities.ToolOutcomeFailed || len(admind.reached) != 0 {
			t.Fatalf("%q answered %+v (%v) after reaching %v", input, answer, errorValue, admind.reached)
		}
	}
}

func TestRunToolsReachAdmindAsTheRequester(t *testing.T) {
	answers := map[string]string{
		hostRunListToolName:   aRunPage,
		hostRunGetToolName:    aRunHoldingACall,
		hostRunRetryToolName:  `{"taskRunID":"run-2","status":"planned"}`,
		hostRunDeleteToolName: `{"taskRunID":"run-1","status":"deleted"}`,
	}
	for toolName, admindPath := range hostRunToolAdmindPaths {
		admind := &admindRunsForTest{answers: map[string]string{admindPath: answers[toolName]}}
		if _, errorValue := admind.service(t).invokeHostRunTool(context.Background(), recordRequestOf(toolName, `{"taskRunID":"run-1"}`)); errorValue != nil {
			t.Fatalf("%s: %v", toolName, errorValue)
		}
		if admind.bodies[admindPath] != `{"taskRunID":"run-1"}` {
			t.Fatalf("%s reached %v with %v", toolName, admind.reached, admind.bodies)
		}
	}
}

func TestRunListNamesEveryStatusARunCanHave(t *testing.T) {
	var input struct {
		Properties struct {
			Status struct {
				Enum []string `json:"enum"`
			} `json:"status"`
		} `json:"properties"`
	}
	if errorValue := json.Unmarshal(descriptorForCapabilityToolTest(t, hostRunListToolName).InputSchema, &input); errorValue != nil {
		t.Fatal(errorValue)
	}
	statuses := []string{
		string(agentcontract.TaskStatusPlanned), string(agentcontract.TaskStatusRunning), string(agentcontract.TaskStatusWaitingUserInput),
		string(agentcontract.TaskStatusWaitingApproval), string(agentcontract.TaskStatusBlocked), string(agentcontract.TaskStatusInterrupted),
		string(agentcontract.TaskStatusCompleted), string(agentcontract.TaskStatusFailed), string(agentcontract.TaskStatusCancelled),
	}
	if !slices.Equal(input.Properties.Status.Enum, statuses) {
		t.Fatalf("host_run_list offers %v, a run has %v", input.Properties.Status.Enum, statuses)
	}
}
