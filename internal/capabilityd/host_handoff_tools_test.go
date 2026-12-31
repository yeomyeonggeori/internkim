package capabilityd

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

type relayHandoffDoor struct {
	status   int
	document string
	path     string
	asked    string
}

func (door *relayHandoffDoor) serve(writer http.ResponseWriter, request *http.Request) {
	body, _ := io.ReadAll(request.Body)
	door.path, door.asked = request.URL.Path, string(body)
	writer.WriteHeader(door.status)
	_, _ = io.WriteString(writer, door.document)
}

func askedAtTheHandoffDoor(t *testing.T, door *relayHandoffDoor, toolName string, input string, requestContext map[string]string) capabilities.ToolInvokeResponse {
	t.Helper()
	server := httptest.NewServer(http.HandlerFunc(door.serve))
	t.Cleanup(server.Close)
	document, _ := json.Marshal(map[string]any{"input": json.RawMessage(input), "context": requestContext})
	service := Service{Configuration: Configuration{RelayBaseURL: server.URL}}
	answered, errorValue := service.invokeCapabilityTool(context.Background(), toolName, strings.NewReader(string(document)))
	if errorValue != nil {
		t.Fatalf("%s: %v", toolName, errorValue)
	}
	return answered
}

func TestHandoffsAreListedForTheRequesterTheCallNames(t *testing.T) {
	door := &relayHandoffDoor{status: http.StatusOK, document: `{"handoffs":[]}`}

	answered := askedAtTheHandoffDoor(t, door, hostHandoffListToolName, `{}`, askedIn("Sample@example.com"))

	if answered.IsError || string(answered.Result) != `{"handoffs":[]}` {
		t.Fatalf("expected the relay's list, got %+v", answered)
	}
	if door.path != relayWaitingHandoffsPath || door.asked != `{"requesterEmail":"sample@example.com"}` {
		t.Fatalf("the relay was asked %s with %s", door.path, door.asked)
	}
}

func TestACallThatNamesNoRequesterReachesNoHandoff(t *testing.T) {
	for toolName, input := range map[string]string{
		hostHandoffListToolName:   `{}`,
		hostHandoffUpdateToolName: `{"handoffID":"handoff-1","outcome":"done"}`,
	} {
		door := &relayHandoffDoor{status: http.StatusOK, document: `{"handoffs":[]}`}

		answered := askedAtTheHandoffDoor(t, door, toolName, input, map[string]string{})

		if answered.ErrorCode != "invalid_input" || door.path != "" {
			t.Fatalf("%s answered %+v after asking the relay %q", toolName, answered, door.path)
		}
	}
}

func TestAHandoffIsEndedAsTheRequesterTheCallNames(t *testing.T) {
	door := &relayHandoffDoor{status: http.StatusOK, document: `{"handoffID":"handoff-1","outcome":"abandoned"}`}

	answered := askedAtTheHandoffDoor(t, door, hostHandoffUpdateToolName, `{"handoffID":"handoff-1","outcome":"abandoned"}`, askedIn("sample@example.com"))

	if answered.IsError || len(answered.Effects) != 1 || answered.Effects[0].ID != "handoff-1" {
		t.Fatalf("expected the hand-over to be recorded as changed, got %+v", answered)
	}
	if door.path != relayHandoffEndingPath || door.asked != `{"handoffID":"handoff-1","requesterEmail":"sample@example.com","outcome":"abandoned"}` {
		t.Fatalf("the relay was asked %s with %s", door.path, door.asked)
	}
}

func TestWhatTheRelayRefusesAboutAHandoffIsAnsweredInItsWords(t *testing.T) {
	for status, errorCode := range map[int]string{
		http.StatusNotFound: "not_found",
		http.StatusConflict: "conflict",
	} {
		door := &relayHandoffDoor{status: status, document: `{"error":"this step is finished on its own page"}`}

		answered := askedAtTheHandoffDoor(t, door, hostHandoffUpdateToolName, `{"handoffID":"handoff-1","outcome":"done"}`, askedIn("sample@example.com"))

		if !answered.IsError || answered.ErrorCode != errorCode || !strings.Contains(string(answered.Result), "finished on its own page") {
			t.Fatalf("a relay answering %d was carried as %+v", status, answered)
		}
	}
}
