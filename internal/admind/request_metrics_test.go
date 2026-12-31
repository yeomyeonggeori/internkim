package admind

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestProxyScopedTaskListForwardsPaginationQuery(t *testing.T) {
	blueclawServer := httptest.NewServer(http.HandlerFunc(func(responseWriter http.ResponseWriter, request *http.Request) {
		if request.Method != http.MethodGet {
			t.Fatalf("method = %s", request.Method)
		}
		expectedURL := "/admin/api/run?dailyCostTaskRunLimit=500&includeCost=true&includeTotal=true&limit=15&offset=15&viewerEmail=member%40example.com&viewerIsAdmin=false"
		if request.URL.String() != expectedURL {
			t.Fatalf("blueclaw task URL = %s", request.URL.String())
		}
		responseWriter.Header().Set("Content-Type", "application/json")
		responseWriter.WriteHeader(http.StatusOK)
		_, _ = responseWriter.Write([]byte(`{"taskRuns":[{"taskRunID":"task-16","status":"completed"}],"totalCount":60}`))
	}))
	t.Cleanup(blueclawServer.Close)

	service := NewService(Configuration{BlueclawBaseURL: blueclawServer.URL})
	request := httptest.NewRequest(http.MethodGet, "/runs/api?limit=15&offset=15&includeTotal=true&includeCost=true&dailyCostTaskRunLimit=500", nil)
	responseRecorder := httptest.NewRecorder()

	service.proxyScopedTaskList(responseRecorder, request, "member@example.com", false)

	if responseRecorder.Code != http.StatusOK {
		t.Fatalf("status = %d body = %s", responseRecorder.Code, responseRecorder.Body.String())
	}
	var body map[string]any
	if errorValue := json.NewDecoder(responseRecorder.Body).Decode(&body); errorValue != nil {
		t.Fatal(errorValue)
	}
	if body["totalCount"] != float64(60) {
		t.Fatalf("totalCount = %#v", body["totalCount"])
	}
}

func TestProxyScopedTaskDeleteForwardsViewerContext(t *testing.T) {
	blueclawServer := httptest.NewServer(http.HandlerFunc(func(responseWriter http.ResponseWriter, request *http.Request) {
		if request.Method != http.MethodPost {
			t.Fatalf("method = %s", request.Method)
		}
		if request.URL.String() != "/admin/api/run/delete" {
			t.Fatalf("blueclaw task delete URL = %s", request.URL.String())
		}
		var body map[string]any
		if errorValue := json.NewDecoder(request.Body).Decode(&body); errorValue != nil {
			t.Fatal(errorValue)
		}
		if body["taskRunID"] != "task-1" || body["viewerEmail"] != "member@example.com" || body["viewerIsAdmin"] != true {
			t.Fatalf("unexpected delete body = %#v", body)
		}
		responseWriter.Header().Set("Content-Type", "application/json")
		responseWriter.WriteHeader(http.StatusOK)
		_, _ = responseWriter.Write([]byte(`{"status":"deleted","taskRunID":"task-1"}`))
	}))
	t.Cleanup(blueclawServer.Close)

	service := NewService(Configuration{BlueclawBaseURL: blueclawServer.URL})
	request := httptest.NewRequest(http.MethodDelete, "/runs/api/task-1", nil)
	responseRecorder := httptest.NewRecorder()

	service.proxyScopedTaskDelete(responseRecorder, request, "member@example.com", true)

	if responseRecorder.Code != http.StatusOK {
		t.Fatalf("status = %d body = %s", responseRecorder.Code, responseRecorder.Body.String())
	}
	var body map[string]any
	if errorValue := json.NewDecoder(responseRecorder.Body).Decode(&body); errorValue != nil {
		t.Fatal(errorValue)
	}
	if body["status"] != "deleted" || body["taskRunID"] != "task-1" {
		t.Fatalf("unexpected response = %#v", body)
	}
}

func TestDeleteRunForwardsViewerContext(t *testing.T) {
	blueclawServer := httptest.NewServer(http.HandlerFunc(func(responseWriter http.ResponseWriter, request *http.Request) {
		if request.Method != http.MethodPost {
			t.Fatalf("method = %s", request.Method)
		}
		if request.URL.String() != "/admin/api/run/delete" {
			t.Fatalf("blueclaw task delete URL = %s", request.URL.String())
		}
		var body map[string]any
		if errorValue := json.NewDecoder(request.Body).Decode(&body); errorValue != nil {
			t.Fatal(errorValue)
		}
		if body["taskRunID"] != "task-1" || body["viewerEmail"] != "member@example.com" || body["viewerIsAdmin"] != true {
			t.Fatalf("unexpected delete body = %#v", body)
		}
		responseWriter.Header().Set("Content-Type", "application/json")
		responseWriter.WriteHeader(http.StatusOK)
		_, _ = responseWriter.Write([]byte(`{"status":"deleted","taskRunID":"task-1"}`))
	}))
	t.Cleanup(blueclawServer.Close)

	service := NewService(Configuration{BlueclawBaseURL: blueclawServer.URL})
	request := httptest.NewRequest(http.MethodPost, runDeletePath, strings.NewReader(`{"taskRunID":"task-1","viewerEmail":"forged@example.com"}`))
	responseRecorder := httptest.NewRecorder()

	service.deleteRun(responseRecorder, request, "member@example.com", true)

	if responseRecorder.Code != http.StatusOK {
		t.Fatalf("status = %d body = %s", responseRecorder.Code, responseRecorder.Body.String())
	}
	var body map[string]any
	if errorValue := json.NewDecoder(responseRecorder.Body).Decode(&body); errorValue != nil {
		t.Fatal(errorValue)
	}
	if body["status"] != "deleted" || body["taskRunID"] != "task-1" {
		t.Fatalf("unexpected response = %#v", body)
	}
}

func TestAdminLearningDiagnosticsReadsBlueclawOverview(t *testing.T) {
	blueclawServer := httptest.NewServer(http.HandlerFunc(func(responseWriter http.ResponseWriter, request *http.Request) {
		if request.Method != http.MethodGet || request.URL.Path != "/admin/api/agent-learning/overview" {
			t.Fatalf("blueclaw request = %s %s", request.Method, request.URL.String())
		}
		responseWriter.Header().Set("Content-Type", "application/json")
		_, _ = responseWriter.Write([]byte(`{"settings":{"enabled":true,"activeLimit":20},"reviews":[]}`))
	}))
	t.Cleanup(blueclawServer.Close)

	service := NewService(Configuration{BlueclawBaseURL: blueclawServer.URL})
	request := httptest.NewRequest(http.MethodGet, "/admin/api/diagnostics/learning", nil)
	request.RemoteAddr = "127.0.0.1:40000"
	responseRecorder := httptest.NewRecorder()

	service.handleAdmin(responseRecorder, request)

	if responseRecorder.Code != http.StatusOK {
		t.Fatalf("status = %d body = %s", responseRecorder.Code, responseRecorder.Body.String())
	}
	var body struct {
		Settings struct {
			Enabled bool `json:"enabled"`
		} `json:"settings"`
	}
	if errorValue := json.NewDecoder(responseRecorder.Body).Decode(&body); errorValue != nil {
		t.Fatal(errorValue)
	}
	if !body.Settings.Enabled {
		t.Fatalf("overview settings were not forwarded: %s", responseRecorder.Body.String())
	}
}
