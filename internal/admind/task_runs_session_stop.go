package admind

import (
	"encoding/json"
	"net/http"
	"strings"

	"github.com/yeomyeonggeori/internkim/internal/runtime/blueclaw"
)

const requesterSessionStopReason = "user requested session stop"

type sessionStopRequest struct {
	ConversationID string `json:"conversationID"`
	ThreadRootID   string `json:"threadRootID"`
}

type blueclawThreadCancelRequest struct {
	ThreadConversationID string `json:"threadConversationID"`
	ThreadReplyTargetID  string `json:"threadReplyTargetID"`
	RequesterEmail       string `json:"requesterEmail,omitempty"`
	Reason               string `json:"reason"`
}

type sessionStopAnswer struct {
	StoppedRunCount int `json:"stoppedRunCount"`
}

func (service *Service) stopScopedSession(responseWriter http.ResponseWriter, request *http.Request, viewerEmail string, isViewerAdmin bool) {
	if request.Method != http.MethodPost {
		http.NotFound(responseWriter, request)
		return
	}
	session, isNamed := sessionNamedIn(request)
	if !isNamed {
		http.Error(responseWriter, "conversationID and threadRootID are required", http.StatusBadRequest)
		return
	}
	cancelRequest := blueclawThreadCancelRequest{
		ThreadConversationID: blueclaw.MessengerConversationAddress(session.ConversationID),
		ThreadReplyTargetID:  blueclaw.MessengerThreadAddress(session.ConversationID, session.ThreadRootID),
		RequesterEmail:       stoppableRequesterOf(viewerEmail, isViewerAdmin),
		Reason:               requesterSessionStopReason,
	}
	var cancelled blueclawTaskCancelAnswer
	if errorValue := service.blueclawJSONRequest(request.Context(), http.MethodPost, "/admin/api/run/cancel", cancelRequest, &cancelled); errorValue != nil {
		http.Error(responseWriter, errorValue.Error(), http.StatusServiceUnavailable)
		return
	}
	service.writeJSON(responseWriter, sessionStopAnswer{StoppedRunCount: cancelled.CancelledTaskRunCount})
}

func sessionNamedIn(request *http.Request) (sessionStopRequest, bool) {
	var session sessionStopRequest
	if json.NewDecoder(request.Body).Decode(&session) != nil {
		return sessionStopRequest{}, false
	}
	session.ConversationID = strings.TrimSpace(session.ConversationID)
	session.ThreadRootID = strings.TrimSpace(session.ThreadRootID)
	return session, session.ConversationID != "" && session.ThreadRootID != ""
}
