package admind

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"

	"github.com/yeomyeonggeori/internkim/pkg/capabilityprotocol"
	capabilityschema "github.com/yeomyeonggeori/internkim/pkg/capabilityprotocol/jsonschema"
)

const aWaitingRun = `{"taskRunID":"run-1","status":"waiting_approval","requesterPersonID":"person-1","requesterDisplayName":"이샘플","originConversationID":"channel-1","originReplyTargetID":"buzz:channel-1:request-1","prompt":"지난 보고서를 지워 줘","isContentWithheld":false,"createdAt":"2026-12-30T01:00:00Z","updatedAt":"2026-12-30T01:00:05Z","heldCall":{"holdID":"hold-1","toolName":"task_delete","sideEffectClass":"destructive","question":"지울까요?","input":{"taskHint":"지난 보고서"},"offersChoices":false}}`

type blueclawRunsForTest struct {
	query  url.Values
	status int
	answer string
}

func (blueclaw *blueclawRunsForTest) serve(t *testing.T) *Service {
	t.Helper()
	server := httptest.NewServer(http.HandlerFunc(func(responseWriter http.ResponseWriter, request *http.Request) {
		blueclaw.query = request.URL.Query()
		if blueclaw.status != 0 {
			http.Error(responseWriter, blueclaw.answer, blueclaw.status)
			return
		}
		responseWriter.Header().Set("Content-Type", "application/json")
		_, _ = io.WriteString(responseWriter, blueclaw.answer)
	}))
	t.Cleanup(server.Close)
	return NewService(Configuration{BlueclawBaseURL: server.URL})
}

func requireTheToolsResultShape(t *testing.T, toolName string, answered *httptest.ResponseRecorder) {
	t.Helper()
	schema := capabilityprotocol.MustGeneratedToolDescriptors(toolName)[0].ResultContract.Schema
	check, errorValue := capabilityschema.ValidateResult(schema, answered.Body.Bytes())
	if errorValue != nil || len(check.UnknownFields) > 0 {
		t.Fatalf("%s does not declare what admind answers: %v, undeclared %v", toolName, errorValue, check.UnknownFields)
	}
}

type runAnswerer func(http.ResponseWriter, *http.Request, string, bool)

func askForRuns(answer runAnswerer, input string, isViewerAdmin bool) *httptest.ResponseRecorder {
	recorder := httptest.NewRecorder()
	answer(recorder, httptest.NewRequest(http.MethodPost, runListPath, strings.NewReader(input)), "member@example.com", isViewerAdmin)
	return recorder
}

func TestRunListReadsOnesOwnUntilAnAdministratorAsksForEveryones(t *testing.T) {
	for _, testCase := range []struct {
		input         string
		isViewerAdmin bool
		status        int
		readsEveryone string
	}{
		{`{}`, false, http.StatusOK, "false"},
		{`{}`, true, http.StatusOK, "false"},
		{`{"scope":"all"}`, true, http.StatusOK, "true"},
		{`{"scope":"all"}`, false, http.StatusForbidden, ""},
		{`{"scope":"someone@example.com"}`, true, http.StatusBadRequest, ""},
	} {
		blueclaw := &blueclawRunsForTest{answer: `{"taskRuns":[],"totalCount":0}`}
		answered := askForRuns(blueclaw.serve(t).listRuns, testCase.input, testCase.isViewerAdmin)
		if answered.Code != testCase.status || blueclaw.query.Get("viewerIsAdmin") != testCase.readsEveryone {
			t.Errorf("%s from an administrator=%v answered %d and asked Blueclaw as administrator %q", testCase.input, testCase.isViewerAdmin, answered.Code, blueclaw.query.Get("viewerIsAdmin"))
		}
		if blueclaw.query != nil && blueclaw.query.Get("viewerEmail") != "member@example.com" {
			t.Errorf("Blueclaw was asked for %q", blueclaw.query.Get("viewerEmail"))
		}
	}
}

func TestRunListSaysWhatAWaitingRunHoldsAndWhichPermissionAnswersIt(t *testing.T) {
	blueclaw := &blueclawRunsForTest{answer: `{"taskRuns":[` + aWaitingRun + `],"totalCount":3,"nextCursor":"page-2"}`}
	answered := askForRuns(blueclaw.serve(t).listRuns, `{"status":"waiting_approval","limit":1,"cursor":"page-1"}`, false)

	if blueclaw.query.Get("status") != "waiting_approval" || blueclaw.query.Get("limit") != "1" || blueclaw.query.Get("cursor") != "page-1" || blueclaw.query.Get("includeTotal") != "true" {
		t.Fatalf("Blueclaw was asked for %v", blueclaw.query)
	}
	requireTheToolsResultShape(t, "host_run_list", answered)
	var list runListView
	if errorValue := json.Unmarshal(answered.Body.Bytes(), &list); errorValue != nil || len(list.Runs) != 1 || list.Runs[0].HeldCall == nil {
		t.Fatalf("the list answered %s (%v)", answered.Body.String(), errorValue)
	}
	held := *list.Runs[0].HeldCall
	if list.TotalCount != 3 || list.NextCursor != "page-2" || held.HoldID != "hold-1" || held.ToolName != "task_delete" || held.Permission != "delete" || held.Question != "지울까요?" {
		t.Fatalf("the waiting run reads as %+v holding %+v", list, held)
	}
	if held.Input != "" || strings.Contains(answered.Body.String(), "sideEffectClass") {
		t.Fatalf("the list carries more of the held call than its summary: %s", answered.Body.String())
	}
}

func TestRunListAddsUpCostsOnlyWhenAsked(t *testing.T) {
	costly := `{"taskRuns":[],"totalCount":900,"dailyCostSummaries":[{"date":"2026-12-30","costUSD":0.5,"taskRunCount":2,"llmCallCount":7}],"dailyCostScope":{"taskRunLimit":500,"taskRunCount":500,"totalTaskRunCount":900,"isTruncated":true}}`
	blueclaw := &blueclawRunsForTest{answer: costly}
	service := blueclaw.serve(t)

	withCosts := askForRuns(service.listRuns, `{"includeCosts":true}`, false)
	if blueclaw.query.Get("includeCost") != "true" || !strings.Contains(withCosts.Body.String(), `"dailyCosts":[{"date":"2026-12-30","costUSD":0.5,"taskRunCount":2,"llmCallCount":7}],"dailyCostRunCount":500`) {
		t.Fatalf("costs were asked for and the answer was %s", withCosts.Body.String())
	}
	requireTheToolsResultShape(t, "host_run_list", withCosts)
	withoutCosts := askForRuns(service.listRuns, `{}`, false)
	if blueclaw.query.Get("includeCost") != "false" || strings.Contains(withoutCosts.Body.String(), "dailyCost") {
		t.Fatalf("costs nobody asked for were answered: %s", withoutCosts.Body.String())
	}
}

func TestRunListRefusesAPageItCannotRead(t *testing.T) {
	blueclaw := &blueclawRunsForTest{status: http.StatusBadRequest, answer: "cursor is not one a previous list gave"}
	service := blueclaw.serve(t)
	for _, input := range []string{`{"limit":101}`, `{"limit":-1}`, `{"offset":15,"cursor":"page-2"}`, `not json`, `{"cursor":"invented"}`} {
		if answered := askForRuns(service.listRuns, input, false); answered.Code != http.StatusBadRequest {
			t.Errorf("%s answered %d", input, answered.Code)
		}
	}
}

func TestRunDetailShowsTheHeldInputTheToolsAndTheMessages(t *testing.T) {
	events := []recordedTaskEvent{
		{Name: "blueclaw.launch.origin", Body: `{"sourceReference":"buzz:buzz:channel-1:request-1"}`, CreatedAt: "2026-12-30T01:00:00Z"},
		{Name: "tool.task_search.requested", Body: `{"observationID":"call-1","input":{"query":"private words"}}`, CreatedAt: "2026-12-30T01:00:01Z"},
		{Name: "tool.shell.requested", Body: `{"observationID":"call-2"}`, CreatedAt: "2026-12-30T01:00:02Z"},
		{Name: "tool.shell.result", Body: `{"observationID":"call-2","summary":"exit 1","failure":{"kind":"execution"}}`, CreatedAt: "2026-12-30T01:00:03Z"},
		{Name: "tool.task_search.result", Body: `{"observationID":"call-1"}`, CreatedAt: "2026-12-30T01:00:04Z"},
		{Name: "connector.reply.sent", Body: `{"replyKind":"progress","dispatchID":"progress-1"}`},
		{Name: "connector.reply.sent", Body: `{"replyKind":"success","dispatchID":"answer-1"}`},
	}
	document, _ := json.Marshal(events)
	blueclaw := &blueclawRunsForTest{answer: `{"taskRun":` + aWaitingRun + `,"taskEvents":` + string(document) + `,"contentReaders":[{"personID":"person-2","displayName":"박예시","state":"requested"}],"isViewersOwn":true,"canAskForContent":false}`}
	answered := askForRuns(blueclaw.serve(t).getRun, `{"taskRunID":"run-1"}`, false)

	requireTheToolsResultShape(t, "host_run_get", answered)
	var detail runDetailView
	if errorValue := json.Unmarshal(answered.Body.Bytes(), &detail); errorValue != nil {
		t.Fatalf("the run answered %s (%v)", answered.Body.String(), errorValue)
	}
	if !detail.IsOwn || detail.HeldCall == nil || detail.HeldCall.Input != `{"taskHint":"지난 보고서"}` || len(detail.ContentReaders) != 1 {
		t.Fatalf("the run reads as %+v", detail)
	}
	if detail.RequestMessageID != "request-1" || detail.AnswerMessageID != "answer-1" {
		t.Fatalf("the run points at request %q and answer %q", detail.RequestMessageID, detail.AnswerMessageID)
	}
	if len(detail.ToolCalls) != 2 || detail.ToolCalls[0].Status != toolCallSucceeded || detail.ToolCalls[0].EndedAt != "2026-12-30T01:00:04Z" || detail.ToolCalls[1].Status != toolCallFailed || detail.ToolCalls[1].Failure != "exit 1" {
		t.Fatalf("the tool calls read as %+v", detail.ToolCalls)
	}
	if strings.Contains(answered.Body.String(), "private words") {
		t.Fatalf("the run repeats what a tool was asked: %s", answered.Body.String())
	}
}

func TestToolCallsWithoutAnEndAreRunningAndACancelledOneHasEnded(t *testing.T) {
	calls := toolCallsIn([]recordedTaskEvent{
		{Name: "tool.shell.requested", Body: `{}`, CreatedAt: "2026-12-30T01:00:01Z"},
		{Name: "tool.shell.cancelled", Body: `{}`, CreatedAt: "2026-12-30T01:00:02Z"},
		{Name: "tool.shell.requested", Body: `{}`, CreatedAt: "2026-12-30T01:00:03Z"},
	})
	if len(calls) != 2 || calls[0].Status != toolCallCancelled || calls[1].Status != toolCallRunning || calls[1].EndedAt != "" {
		t.Fatalf("the calls read as %+v", calls)
	}
}

func TestMessagesAreFoundOnlyByTheirExactShape(t *testing.T) {
	launch := func(reference string) []recordedTaskEvent {
		body, _ := json.Marshal(map[string]string{"sourceReference": reference})
		return []recordedTaskEvent{{Name: "agent.task_launched", Body: string(body)}}
	}
	for reference, expected := range map[string]string{
		"buzz:buzz:channel-1:request-1": "request-1",
		"buzz:channel-1:request-1":      "",
		"buzz:buzz:channel-2:request-1": "",
		"buzz:buzz:channel-1:":          "",
		"":                              "",
	} {
		if found := requestMessageIDIn(launch(reference), "buzz:channel-1"); found != expected {
			t.Errorf("%q names the request %q, want %q", reference, found, expected)
		}
	}
	replied := func(kind string, dispatchID string) recordedTaskEvent {
		return recordedTaskEvent{Name: "connector.reply.sent", Body: `{"replyKind":"` + kind + `","dispatchID":"` + dispatchID + `"}`}
	}
	if found := answerMessageIDIn([]recordedTaskEvent{replied("success", "answer-1"), replied("success", "answer-2"), replied("user_notice", "notice-1"), replied("success", "buzz:channel-1:answer-3")}); found != "answer-2" {
		t.Errorf("the latest answer is %q", found)
	}
	if found := answerMessageIDIn([]recordedTaskEvent{replied("progress", "progress-1"), replied("user_notice", "notice-1")}); found != "notice-1" {
		t.Errorf("a failed run's notice is %q", found)
	}
	if found := answerMessageIDIn([]recordedTaskEvent{replied("progress", "progress-1"), {Name: "connector.reply.sent", Body: "{not json"}}); found != "" {
		t.Errorf("a run that only reported progress answered in %q", found)
	}
}

func TestARunTheViewerCannotSeeIsNotFound(t *testing.T) {
	blueclaw := &blueclawRunsForTest{status: http.StatusNotFound, answer: "task run not found"}
	service := blueclaw.serve(t)
	for name, answer := range map[string]runAnswerer{"get": service.getRun, "held call": service.getHeldCall} {
		if answered := askForRuns(answer, `{"taskRunID":"run-1"}`, false); answered.Code != http.StatusNotFound || !strings.Contains(answered.Body.String(), "not found") {
			t.Errorf("%s answered %d %s", name, answered.Code, answered.Body.String())
		}
		if answered := askForRuns(answer, `{}`, false); answered.Code != http.StatusBadRequest {
			t.Errorf("%s without a run answered %d", name, answered.Code)
		}
	}
}

func TestRunRoutesAskWhoIsReading(t *testing.T) {
	router := (&Service{}).router()
	for _, path := range []string{runListPath, runDetailPath, runHeldCallPath, runDeletePath} {
		recorder := httptest.NewRecorder()
		router.ServeHTTP(recorder, httptest.NewRequest(http.MethodPost, path, strings.NewReader(`{"taskRunID":"run-1"}`)))
		if recorder.Code != http.StatusUnauthorized {
			t.Errorf("%s answered %d to nobody", path, recorder.Code)
		}
	}
}
