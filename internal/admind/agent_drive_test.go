package admind

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

func TestAConversationOverTheAgentAPIIsTheCallersOwn(t *testing.T) {
	var askedAbout []string
	blueclaw := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		askedAbout = append(askedAbout, request.URL.Query().Get("conversationID"))
		_, _ = writer.Write([]byte("{}"))
	}))
	defer blueclaw.Close()
	service := &Service{Configuration: Configuration{BlueclawBaseURL: blueclaw.URL}}
	sample := publicToolGatewayActor{Actor: capabilities.ActorContext{PersonID: "person-1", Scopes: []string{capabilities.PublicPermissionWrite}}}

	for _, named := range []string{"test", "dm:api:person-1:test", "dm:api:person-2:test"} {
		service.handleAgentReplies(httptest.NewRecorder(), httptest.NewRequest(http.MethodGet, "/api/v1/agent/replies?conversationID="+named, nil), sample)
	}

	expected := []string{"dm:api:person-1:test", "dm:api:person-1:test", "dm:api:person-1:dm:api:person-2:test"}
	if !slices.Equal(askedAbout, expected) {
		t.Fatalf("replies were read from %v, expected %v", askedAbout, expected)
	}
}

func TestOnlyATokenThatMayDeleteApprovesADeletionOverTheAgentAPI(t *testing.T) {
	for permission, expectedStatus := range map[string]int{capabilities.PublicPermissionWrite: http.StatusForbidden, capabilities.PublicPermissionDelete: http.StatusOK} {
		var placeAsked capabilities.ReplyPlace
		isDelivered := false
		blueclaw := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
			if request.URL.Path == capabilities.AwaitedCallPath {
				_ = json.NewDecoder(request.Body).Decode(&placeAsked)
				_ = json.NewEncoder(writer).Encode(capabilities.AwaitedCall{IsAwaiting: true, ToolName: "event_delete", SideEffectClass: "destructive"})
				return
			}
			isDelivered = request.URL.Path == "/connectors/api/events"
			_, _ = writer.Write([]byte("{}"))
		}))
		service := &Service{Configuration: Configuration{BlueclawBaseURL: blueclaw.URL}}
		recorder := httptest.NewRecorder()
		request := httptest.NewRequest(http.MethodPost, "/api/v1/agent/messages", strings.NewReader(`{"conversationID":"dm:api:person-1:1","message":"승인"}`))

		service.handleAgentMessage(recorder, request, publicToolGatewayActor{Actor: capabilities.ActorContext{PersonID: "person-1", Email: "sample@example.com", Scopes: []string{permission}}})
		blueclaw.Close()

		if recorder.Code != expectedStatus || isDelivered != (expectedStatus == http.StatusOK) {
			t.Fatalf("a token that may %s answered %d %s (delivered %v)", permission, recorder.Code, recorder.Body.String(), isDelivered)
		}
		if expected := (capabilities.ReplyPlace{RequesterPersonID: "person-1", Platform: "api", ConversationID: "dm:api:person-1:1", ReplyTargetID: "dm:api:person-1:1"}); placeAsked != expected {
			t.Fatalf("the ledger was asked about %+v, expected %+v", placeAsked, expected)
		}
	}
}
