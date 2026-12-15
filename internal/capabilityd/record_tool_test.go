package capabilityd

import (
	"context"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
	"github.com/yeomyeonggeori/internkim/pkg/capabilityprotocol"
)

func recordRequestOf(toolName string, input string) capabilities.ToolInvokeRequest {
	return capabilities.ToolInvokeRequest{
		ToolName: toolName,
		Input:    json.RawMessage(input),
		Context:  capabilityprotocol.ToolInvokeContext{RequesterEmail: "member@example.com"},
	}
}

func TestRecordCallsReachTheRecordAsTheRequester(t *testing.T) {
	var reachedPath, reachedRequester, reachedBody string
	socketPath := admindOnASocket(t, http.HandlerFunc(func(responseWriter http.ResponseWriter, request *http.Request) {
		body, _ := io.ReadAll(request.Body)
		reachedPath = request.URL.Path
		reachedRequester = request.Header.Get(admindRequesterEmailHeader)
		reachedBody = string(body)
		responseWriter.Header().Set("Content-Type", "application/json")
		_, _ = responseWriter.Write([]byte(`{"tool":"leave_balance","result":{"scope":"person","year":2026,"count":1,"balances":[{"personID":"p1","personName":"이샘플","grantedDays":15,"remainingDays":13,"usedDays":2,"tracking":"managed"}]}}`))
	}))
	service := Service{Configuration: Configuration{
		AdmindBaseURL:    admindOnLoopbackThatFailsTheTest(t),
		AdmindSocketPath: socketPath,
	}}

	answer, errorValue := service.invokeRecordTool(context.Background(), recordRequestOf("leave_balance", `{"year":2026}`))
	if errorValue != nil {
		t.Fatalf("leave_balance: %v", errorValue)
	}
	if reachedPath != "/record/api/tools/leave_balance/invoke" {
		t.Fatalf("the call went to %q", reachedPath)
	}
	if reachedRequester != "member@example.com" {
		t.Fatalf("admind was asked as %q", reachedRequester)
	}
	if reachedBody != `{"input":{"year":2026}}` {
		t.Fatalf("the input arrived as %q", reachedBody)
	}
	if answer.Outcome != capabilities.ToolOutcomeSucceeded || answer.SelectedBackend != "record" {
		t.Fatalf("answered %+v", answer)
	}
	if !strings.Contains(string(answer.Result), `"remainingDays":13`) {
		t.Fatalf("the result came back as %s", answer.Result)
	}
}

// A hint the record could not resolve comes back with the candidates to choose
// from, and the model needs both, so neither is summarised away.
func TestAnUnresolvedRecordHintReachesTheModelWithItsCandidates(t *testing.T) {
	socketPath := admindOnASocket(t, http.HandlerFunc(func(responseWriter http.ResponseWriter, request *http.Request) {
		responseWriter.Header().Set("Content-Type", "application/json")
		responseWriter.WriteHeader(http.StatusConflict)
		_, _ = responseWriter.Write([]byte(`{"error":"연차 could be two of them","errorCode":"leave_not_found","failureStage":"target_resolution","retryable":true,"safeRetry":true,"candidates":["이샘플 · 연차 · 2026-11-02","이샘플 · 연차 · 2026-11-09"]}`))
	}))
	service := Service{Configuration: Configuration{
		AdmindBaseURL:    admindOnLoopbackThatFailsTheTest(t),
		AdmindSocketPath: socketPath,
	}}

	answer, errorValue := service.invokeRecordTool(context.Background(), recordRequestOf("leave_decide", `{"leaveHint":"연차","decision":"approved"}`))
	if errorValue != nil {
		t.Fatalf("leave_decide: %v", errorValue)
	}
	if answer.Outcome != capabilities.ToolOutcomeFailed {
		t.Fatalf("a refusal answered as %s", answer.Outcome)
	}
	if answer.ErrorCode != "leave_not_found" || answer.FailureStage != "target_resolution" || !answer.Retryable || !answer.SafeRetry {
		t.Fatalf("the refusal's own facts did not survive: %+v", answer)
	}
	if !strings.Contains(answer.Message, "could be two of them") {
		t.Fatalf("the record's own words did not survive: %q", answer.Message)
	}
	if !strings.Contains(string(answer.Result), "2026-11-09") {
		t.Fatalf("the candidates did not survive: %s", answer.Result)
	}
}

// SvelteKit's error() words a refusal as "message" where the API's own
// refusals word it as "error".
func TestARefusalTheFrameworkWordedReachesTheModelToo(t *testing.T) {
	socketPath := admindOnASocket(t, http.HandlerFunc(func(responseWriter http.ResponseWriter, request *http.Request) {
		responseWriter.Header().Set("Content-Type", "application/json")
		responseWriter.WriteHeader(http.StatusForbidden)
		_, _ = responseWriter.Write([]byte(`{"message":"this token may not delete"}`))
	}))
	service := Service{Configuration: Configuration{
		AdmindBaseURL:    admindOnLoopbackThatFailsTheTest(t),
		AdmindSocketPath: socketPath,
	}}

	answer, errorValue := service.invokeRecordTool(context.Background(), recordRequestOf("attendance_update", `{"corrections":[]}`))
	if errorValue != nil {
		t.Fatalf("attendance_update: %v", errorValue)
	}
	if answer.Message != "this token may not delete" || answer.Content != "this token may not delete" {
		t.Fatalf("the refusal reached the model as %q and %q", answer.Message, answer.Content)
	}
	if answer.ErrorCode != "" || answer.FailureStage != "" || answer.Retryable {
		t.Fatalf("facts the refusal never stated were made up from its status: %+v", answer)
	}
}

func TestARecordCallRefusesRatherThanSendARequesterNobodyHonours(t *testing.T) {
	service := Service{Configuration: Configuration{AdmindBaseURL: admindOnLoopbackThatFailsTheTest(t)}}

	_, errorValue := service.invokeRecordTool(context.Background(), recordRequestOf("leave_list", `{}`))
	if errorValue == nil {
		t.Fatal("the call went somewhere without an admind socket to go to")
	}
	if !strings.Contains(errorValue.Error(), "socket") {
		t.Fatalf("the failure does not say the socket is missing: %v", errorValue)
	}
}

func TestOnlyTheRecordsOwnToolsAreServedHere(t *testing.T) {
	service := Service{Configuration: Configuration{AdmindBaseURL: admindOnLoopbackThatFailsTheTest(t)}}

	_, errorValue := service.invokeRecordTool(context.Background(), recordRequestOf("leave_forget", `{}`))
	if errorValue == nil || !strings.Contains(errorValue.Error(), "leave_forget") {
		t.Fatalf("a tool this handler does not serve answered anyway: %v", errorValue)
	}
}

func TestEveryToolTheRecordRunsIsRoutedToTheRecord(t *testing.T) {
	recordHandler := reflect.ValueOf(capabilityToolHandler(Service.invokeRecordTool)).Pointer()
	for _, toolName := range toolNamesAnsweredBy(capabilityprotocol.AnsweredByRecord) {
		route, hasRoute := capabilityToolRouteFor(toolName)
		if !hasRoute {
			t.Fatalf("%s is answered by the record and nothing routes to it", toolName)
		}
		if reflect.ValueOf(route.Handler).Pointer() != recordHandler {
			t.Fatalf("%s is answered by the record and its route reaches somewhere else", toolName)
		}
	}
}

func admindOnASocket(t *testing.T, handler http.Handler) string {
	t.Helper()
	directory, errorValue := os.MkdirTemp("", "admind")
	if errorValue != nil {
		t.Fatalf("make the socket directory: %v", errorValue)
	}
	t.Cleanup(func() { _ = os.RemoveAll(directory) })
	socketPath := filepath.Join(directory, "admind.sock")
	listener, errorValue := net.Listen("unix", socketPath)
	if errorValue != nil {
		t.Fatalf("listen on %s: %v", socketPath, errorValue)
	}
	server := httptest.NewUnstartedServer(handler)
	_ = server.Listener.Close()
	server.Listener = listener
	server.Start()
	t.Cleanup(server.Close)
	return socketPath
}

func admindOnLoopbackThatFailsTheTest(t *testing.T) string {
	t.Helper()
	server := httptest.NewServer(http.HandlerFunc(func(responseWriter http.ResponseWriter, request *http.Request) {
		t.Errorf("%s %s reached admind over TCP, where the requester header is ignored", request.Method, request.URL.Path)
		responseWriter.WriteHeader(http.StatusOK)
		_, _ = responseWriter.Write([]byte(`{}`))
	}))
	t.Cleanup(server.Close)
	return server.URL
}

func TestARecordCallCarriesTheAddressOfTheFileItNames(t *testing.T) {
	var asked []fileAskedOfTheRelay
	var reachedBody string
	socketPath := admindOnASocket(t, http.HandlerFunc(func(responseWriter http.ResponseWriter, request *http.Request) {
		body, _ := io.ReadAll(request.Body)
		reachedBody = string(body)
		responseWriter.Header().Set("Content-Type", "application/json")
		_, _ = responseWriter.Write([]byte(`{"tool":"crm_record_import","target":null}`))
	}))
	service := Service{Configuration: Configuration{
		AdmindBaseURL:    admindOnLoopbackThatFailsTheTest(t),
		AdmindSocketPath: socketPath,
		RelayBaseURL:     aRelayHandingOverFiles(t, &asked),
	}}
	request := recordRequestOf("crm_record_import", `{"kind":"organization","attachments":["/workspace/clients.csv"]}`)
	request.Context.RequesterEmail = "sample@example.com"

	if _, errorValue := service.previewRecordToolTarget(context.Background(), request); errorValue != nil {
		t.Fatalf("crm_record_import: %v", errorValue)
	}

	expected := `{"input":{"kind":"organization","attachments":["/workspace/clients.csv"]},"transport":{"openedFiles":[{"path":"/workspace/clients.csv","filename":"clients.csv","contentType":"text/csv","sizeBytes":4,"address":"http://store.test/signed/clients.csv"}]}}`
	if reachedBody != expected {
		t.Fatalf("the record cannot read the workspace, so the file's address travels with the call, got %s", reachedBody)
	}
	if len(asked) != 1 || asked[0].requester != "sample@example.com" {
		t.Fatalf("the file is opened as the person who asked, asked %+v", asked)
	}
}
