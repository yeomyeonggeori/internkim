package centralplane

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"reflect"
	"strings"
	"testing"
)

func TestACalendarEventCarriesItsPeopleAsAddresses(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		if request.URL.Path == "/api/agent/session" {
			writeJSON(writer, map[string]any{"memberID": "member-1", "accessToken": "token-1", "expiresAt": 4102444800})
			return
		}
		writeJSON(writer, []map[string]any{{
			"id":           "task-1",
			"title":        "포틀랜드 출장",
			"note":         "",
			"location":     map[string]any{"name": "Portland"},
			"starts_at":    "2026-08-24T00:00:00+00:00",
			"ends_at":      "2026-08-28T00:00:00+00:00",
			"is_whole_day": true,
			"updated_at":   "2026-08-24T10:00:00+00:00",
			"task_participant": []map[string]any{
				{"member": map[string]any{"email": "kimyesi@example.com"}},
			},
		}})
	}))
	defer server.Close()
	client := New(Settings{AppURL: server.URL, HostCredential: func() string { return "agent-key" }, ProjectURL: server.URL, PublishableKey: "publishable-key"})

	event, found, errorValue := client.EventByID(context.Background(), "buzz", "owner-account", "task-1")
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	if !found {
		t.Fatal("expected the one event the company holds")
	}
	if event.Title != "포틀랜드 출장" || event.Location != "Portland" || !event.IsWholeDay {
		t.Fatalf("event = %+v", event)
	}
	if len(event.ParticipantMails) != 1 || event.ParticipantMails[0] != "kimyesi@example.com" {
		t.Fatalf("a device turns addresses into its own identifiers, got %+v", event.ParticipantMails)
	}
}

type toolCallSeen struct {
	name  string
	input map[string]any
}

func eventToolServer(t *testing.T, answer func(name string) (int, any)) (*Client, *[]toolCallSeen) {
	t.Helper()
	seen := []toolCallSeen{}
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		if request.URL.Path == "/api/agent/session" {
			writeJSON(writer, map[string]any{"memberID": "member-1", "accessToken": "token-1", "expiresAt": 4102444800})
			return
		}
		name := strings.TrimSuffix(strings.TrimPrefix(request.URL.Path, "/api/v1/tools/"), "/invoke")
		var call struct {
			Input map[string]any `json:"input"`
		}
		_ = json.NewDecoder(request.Body).Decode(&call)
		seen = append(seen, toolCallSeen{name: name, input: call.Input})
		status, body := answer(name)
		writer.Header().Set("Content-Type", "application/json")
		writer.WriteHeader(status)
		_ = json.NewEncoder(writer).Encode(body)
	}))
	t.Cleanup(server.Close)
	return New(Settings{AppURL: server.URL, HostCredential: func() string { return "agent-key" }, ProjectURL: server.URL, PublishableKey: "publishable-key"}), &seen
}

func savedAs(eventID string) func(string) (int, any) {
	return func(name string) (int, any) {
		return http.StatusOK, map[string]any{"tool": name, "result": map[string]any{"eventID": eventID}}
	}
}

func TestANewEventIsAddedThroughTheRecordsToolAndSeatsTheWriterWhenItNamesNobody(t *testing.T) {
	client, seen := eventToolServer(t, savedAs("task-9"))

	savedID, errorValue := client.SaveEvent(context.Background(), "kimyesi@example.com", Event{
		Title:      "포틀랜드 출장",
		Location:   "Portland",
		StartsAt:   "2026-08-24T00:00:00Z",
		EndsAt:     "2026-08-28T00:00:00Z",
		IsWholeDay: true,
	})
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	if savedID != "task-9" || len(*seen) != 1 || (*seen)[0].name != "event_add" {
		t.Fatalf("savedID = %q, calls = %+v", savedID, *seen)
	}
	input := (*seen)[0].input
	if input["location"] != "Portland" || input["isWholeDay"] != true {
		t.Fatalf("input = %+v", input)
	}
	if hints, _ := input["participantPersonHints"].([]any); len(hints) != 1 || hints[0] != "kimyesi@example.com" {
		t.Fatalf("an event naming nobody is the writer's own, got %v", input["participantPersonHints"])
	}
	if _, names := input["eventHint"]; names {
		t.Fatalf("a new event names no event, got %v", input["eventHint"])
	}
}

func TestAnEventTheCompanyHoldsIsUpdatedByItsIDAndTheVersionItRead(t *testing.T) {
	client, seen := eventToolServer(t, savedAs("b5f0832c-5193-4f1c-88fd-9213f257229f"))

	if _, errorValue := client.SaveEvent(context.Background(), "kimyesi@example.com", Event{
		CentralID:         "b5f0832c-5193-4f1c-88fd-9213f257229f",
		Title:             "고친 일정",
		StartsAt:          "2026-09-30T01:00:00Z",
		EndsAt:            "2026-09-30T02:00:00Z",
		ParticipantMails:  []string{"kimyesi@example.com", "parkyesi@example.com"},
		ExpectedUpdatedAt: "2026-08-24T10:00:00Z",
	}); errorValue != nil {
		t.Fatal(errorValue)
	}
	call := (*seen)[0]
	if call.name != "event_update" || call.input["eventHint"] != "b5f0832c-5193-4f1c-88fd-9213f257229f" {
		t.Fatalf("call = %+v", call)
	}
	if call.input["expectedUpdatedAt"] != "2026-08-24T10:00:00Z" {
		t.Fatalf("the record refuses a write whose version is gone, so it has to be told, got %v", call.input["expectedUpdatedAt"])
	}
}

func TestAVersionTheRecordNoLongerHoldsIsSaidAsSuch(t *testing.T) {
	client, _ := eventToolServer(t, func(string) (int, any) {
		return http.StatusConflict, map[string]any{"error": "this event changed since the version named here was read", "errorCode": "calendar_event_version_conflict"}
	})

	_, errorValue := client.SaveEvent(context.Background(), "kimyesi@example.com", Event{
		CentralID: "task-9", Title: "고친 일정", StartsAt: "2026-09-30T01:00:00Z", EndsAt: "2026-09-30T02:00:00Z", ExpectedUpdatedAt: "2026-08-24T10:00:00Z",
	})
	if !errors.Is(errorValue, ErrEventVersionGone) {
		t.Fatalf("error = %v", errorValue)
	}
}

func TestRemovingAnEventNamesItToTheRecordsTool(t *testing.T) {
	client, seen := eventToolServer(t, func(name string) (int, any) {
		return http.StatusOK, map[string]any{"tool": name, "result": map[string]any{"eventID": "task-9", "deleted": true}}
	})

	if errorValue := client.DeleteEvent(context.Background(), "kimyesi@example.com", "task-9"); errorValue != nil {
		t.Fatal(errorValue)
	}
	if len(*seen) != 1 || (*seen)[0].name != "event_delete" || (*seen)[0].input["eventHint"] != "task-9" {
		t.Fatalf("calls = %+v", *seen)
	}
}

func TestAnEventTheRecordRefusesToRemoveIsNotReportedAsRemoved(t *testing.T) {
	client, _ := eventToolServer(t, func(string) (int, any) {
		return http.StatusForbidden, map[string]any{"error": "only somebody taking part in this event may remove it"}
	})

	if errorValue := client.DeleteEvent(context.Background(), "kimyesi@example.com", "task-9"); errorValue == nil {
		t.Fatal("a refused removal was reported as done")
	}
}

func TestTheEventInputsAreTheOnesTheRecordsToolsAccept(t *testing.T) {
	event := Event{
		Title: "포틀랜드 출장", Location: "Portland", StartsAt: "2026-08-24T00:00:00Z", EndsAt: "2026-08-28T00:00:00Z",
		IsWholeDay: true, NotifyMinutesBefore: 30,
	}
	written := eventWriteOf("kimyesi@example.com", event)
	assertSameJSON(t, "testdata/event-add-input.json", written)
	assertSameJSON(t, "testdata/event-update-input.json", eventChange{
		EventHint: "b5f0832c-5193-4f1c-88fd-9213f257229f", ExpectedUpdatedAt: "2026-08-24T10:00:00Z", eventWrite: written,
	})
}

func assertSameJSON(t *testing.T, path string, value any) {
	t.Helper()
	expected, errorValue := os.ReadFile(path)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	produced, errorValue := json.Marshal(value)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	var expectedDocument, producedDocument any
	if json.Unmarshal(expected, &expectedDocument) != nil || json.Unmarshal(produced, &producedDocument) != nil {
		t.Fatalf("%s or what was produced is not JSON", path)
	}
	if !reflect.DeepEqual(expectedDocument, producedDocument) {
		t.Fatalf("%s says %s, and the client sends %s", path, expected, produced)
	}
}
