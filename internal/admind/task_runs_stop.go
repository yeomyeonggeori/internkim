package admind

import (
	"encoding/json"
	"net/http"
	"strings"
)

const requesterStopReason = "user requested task stop"

type taskStopRequest struct {
	TaskRunID string `json:"taskRunID"`
}

type blueclawTaskCancelRequest struct {
	TaskRunIDs     []string `json:"taskRunIDs"`
	RequesterEmail string   `json:"requesterEmail,omitempty"`
	Reason         string   `json:"reason"`
}

type blueclawTaskCancelAnswer struct {
	CancelledTaskRunCount int `json:"cancelledTaskRunCount"`
}

type taskStopAnswer struct {
	TaskRunID string `json:"taskRunID"`
	IsStopped bool   `json:"isStopped"`
}

func (service *Service) stopScopedTaskRun(responseWriter http.ResponseWriter, request *http.Request, viewerEmail string, isViewerAdmin bool) {
	if request.Method != http.MethodPost {
		http.NotFound(responseWriter, request)
		return
	}
	var stopRequest taskStopRequest
	if json.NewDecoder(request.Body).Decode(&stopRequest) != nil {
		http.Error(responseWriter, "invalid task stop request", http.StatusBadRequest)
		return
	}
	taskRunID := strings.TrimSpace(stopRequest.TaskRunID)
	if taskRunID == "" {
		http.Error(responseWriter, "taskRunID is required", http.StatusBadRequest)
		return
	}
	cancelRequest := blueclawTaskCancelRequest{
		TaskRunIDs:     []string{taskRunID},
		RequesterEmail: stoppableRequesterOf(viewerEmail, isViewerAdmin),
		Reason:         requesterStopReason,
	}
	var cancelled blueclawTaskCancelAnswer
	if errorValue := service.blueclawJSONRequest(request.Context(), http.MethodPost, "/admin/api/run/cancel", cancelRequest, &cancelled); errorValue != nil {
		http.Error(responseWriter, errorValue.Error(), http.StatusServiceUnavailable)
		return
	}
	service.writeJSON(responseWriter, taskStopAnswer{TaskRunID: taskRunID, IsStopped: cancelled.CancelledTaskRunCount > 0})
}

func stoppableRequesterOf(viewerEmail string, isViewerAdmin bool) string {
	if isViewerAdmin {
		return ""
	}
	return viewerEmail
}
