package capabilityd

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"testing"
)

func answeredByTheShell(body string) func(postedDesktopWork) (int, string) {
	return answeredByTheGateway(http.StatusOK, body)
}

func runCall(command string) string {
	input, _ := json.Marshal(desktopRunInput{Command: command})
	return string(input)
}

func TestACommandRunsInTheRequestersOwnShellAndAnswersItsExitCodeAndOutput(t *testing.T) {
	service, relay := serviceWithARelay(t, answeredByTheShell(`{"requestID":"request-1","exitCode":0,"stdout":"3\n","stderr":""}`))

	response, errorValue := service.invokeDesktopRunTool(context.Background(), desktopCall(desktopRunToolName, " Sample@Example.com ", runCall("sqlite3 -readonly chat.db 'select 3'")))

	if errorValue != nil || response.IsError {
		t.Fatalf("answered %+v, %v", response, errorValue)
	}
	var posted struct {
		RequestID    string    `json:"requestID"`
		DesktopOwner string    `json:"desktopOwner"`
		Needs        string    `json:"needs"`
		Work         shellWork `json:"work"`
	}
	if errorValue := json.Unmarshal(relay.bodies[0], &posted); errorValue != nil {
		t.Fatal(errorValue)
	}
	if posted.DesktopOwner != "sample@example.com" || posted.Needs != shellCapability || posted.Work.RequestID != posted.RequestID || posted.Work.Command != "sqlite3 -readonly chat.db 'select 3'" {
		t.Fatalf("the requester's computer was asked %+v", posted)
	}
	if response.Content != "exitCode=0\nstdout:\n3\n\nstderr:\n" {
		t.Fatalf("the model reads %q", response.Content)
	}
}

func TestACommandThatFailsIsStillAnAnswerTheModelReads(t *testing.T) {
	service, _ := serviceWithARelay(t, answeredByTheShell(`{"requestID":"request-1","exitCode":1,"stdout":"","stderr":"unable to open database file: Operation not permitted"}`))

	response, errorValue := service.invokeDesktopRunTool(context.Background(), desktopCall(desktopRunToolName, "sample@example.com", runCall("sqlite3 chat.db .tables")))

	if errorValue != nil || response.IsError {
		t.Fatalf("a command that ran and failed is its own answer, got %+v, %v", response, errorValue)
	}
	if !strings.Contains(response.Content, "exitCode=1") || !strings.Contains(response.Content, "Operation not permitted") {
		t.Fatalf("the model reads %q", response.Content)
	}
}

func TestACommandEndedByASignalSaysSo(t *testing.T) {
	service, _ := serviceWithARelay(t, answeredByTheShell(`{"requestID":"request-1","exitCode":null,"stdout":"","stderr":""}`))

	response, _ := service.invokeDesktopRunTool(context.Background(), desktopCall(desktopRunToolName, "sample@example.com", runCall("kill -9 $$")))

	if !strings.HasPrefix(response.Content, "exitCode=none, a signal ended it") {
		t.Fatalf("the model reads %q", response.Content)
	}
}

func TestAnAppTooOldToRunACommandIsToldApartFromAnAbsentComputer(t *testing.T) {
	service, _ := serviceWithARelay(t, answeredByTheGateway(http.StatusServiceUnavailable, `{"error":"this person has no desktop that can run this","reason":"cannot_run"}`))

	response, errorValue := service.invokeDesktopRunTool(context.Background(), desktopCall(desktopRunToolName, "sample@example.com", runCall("ls")))

	if errorValue != nil || !response.IsError || response.Content != desktopRunsNoShellMessage {
		t.Fatalf("answered %+v, %v", response, errorValue)
	}
}

func TestAComputerNobodyHasOpenIsAnsweredUnreachable(t *testing.T) {
	service, _ := serviceWithARelay(t, answeredByTheGateway(http.StatusServiceUnavailable, `{"error":"this person has no desktop connected","reason":"not_connected"}`))

	response, _ := service.invokeDesktopRunTool(context.Background(), desktopCall(desktopRunToolName, "sample@example.com", runCall("ls")))

	if !response.IsError || response.Content != desktopUnreachableMessage {
		t.Fatalf("answered %+v", response)
	}
}

func TestAComputerThatDidNotRunTheCommandSaysWhy(t *testing.T) {
	service, _ := serviceWithARelay(t, answeredByTheShell(`{"requestID":"request-1","error":"the person has not let internkim use this computer"}`))

	response, _ := service.invokeDesktopRunTool(context.Background(), desktopCall(desktopRunToolName, "sample@example.com", runCall("ls")))

	if !response.IsError || !strings.Contains(response.Content, "did not run the command: the person has not let internkim use this computer") {
		t.Fatalf("answered %+v", response)
	}
}

func TestACommandTheComputerMayHaveRunIsNotReportedAsNotRun(t *testing.T) {
	service, _ := serviceWithARelay(t, answeredByTheGateway(http.StatusBadGateway, `{"error":"the command ran longer than 110 seconds and was stopped"}`))

	response, _ := service.invokeDesktopRunTool(context.Background(), desktopCall(desktopRunToolName, "sample@example.com", runCall("sleep 200")))

	if !response.IsError || !strings.HasPrefix(response.Content, "it is not known whether the command ran") {
		t.Fatalf("answered %+v", response)
	}
}

func TestAnEmptyCommandIsRefusedBeforeAnythingIsPosted(t *testing.T) {
	service, relay := serviceWithARelay(t, answeredByTheShell(`{}`))

	response, _ := service.invokeDesktopRunTool(context.Background(), desktopCall(desktopRunToolName, "sample@example.com", runCall("   ")))

	if !response.IsError || len(relay.posted) != 0 {
		t.Fatalf("answered %+v after posting %d", response, len(relay.posted))
	}
}
