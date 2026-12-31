package admind

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

const (
	runDetailPath   = "/runs/api/get"
	runHeldCallPath = "/runs/api/held-call"
	runDeletePath   = "/runs/api/delete"
)

type namedRunRequest struct {
	TaskRunID string `json:"taskRunID"`
}

type recordedRunDetail struct {
	TaskRun          recordedRun         `json:"taskRun"`
	TaskEvents       []recordedTaskEvent `json:"taskEvents"`
	ContentReaders   []runContentReader  `json:"contentReaders"`
	IsViewersOwn     bool                `json:"isViewersOwn"`
	CanAskForContent bool                `json:"canAskForContent"`
}

type recordedTaskEvent struct {
	Name      string `json:"name"`
	Body      string `json:"body"`
	CreatedAt string `json:"createdAt"`
}

type runContentReader struct {
	PersonID    string `json:"personID"`
	DisplayName string `json:"displayName,omitempty"`
	State       string `json:"state"`
}

type runDetailView struct {
	runSummary
	HeldCall         *heldCallView      `json:"heldCall,omitempty"`
	IsOwn            bool               `json:"isOwn"`
	ToolCalls        []runToolCall      `json:"toolCalls"`
	RequestMessageID string             `json:"requestMessageID,omitempty"`
	AnswerMessageID  string             `json:"answerMessageID,omitempty"`
	ContentReaders   []runContentReader `json:"contentReaders"`
	CanAskForContent bool               `json:"canAskForContent"`
}

type runHeldCall struct {
	capabilities.AwaitedCall
	HoldID string `json:"holdID"`
}

func (service *Service) getRun(responseWriter http.ResponseWriter, request *http.Request, viewerEmail string, isViewerAdmin bool) {
	recorded, isRead := service.readNamedRun(responseWriter, request, viewerEmail, isViewerAdmin)
	if !isRead {
		return
	}
	run := recorded.TaskRun
	service.writeJSON(responseWriter, runDetailView{
		runSummary:       run.runSummary,
		HeldCall:         heldCallViewOf(run.HeldCall),
		IsOwn:            recorded.IsViewersOwn,
		ToolCalls:        toolCallsIn(recorded.TaskEvents),
		RequestMessageID: requestMessageIDIn(recorded.TaskEvents, run.OriginConversationID),
		AnswerMessageID:  answerMessageIDIn(recorded.TaskEvents),
		ContentReaders:   append([]runContentReader{}, recorded.ContentReaders...),
		CanAskForContent: recorded.CanAskForContent,
	})
}

func (service *Service) getHeldCall(responseWriter http.ResponseWriter, request *http.Request, viewerEmail string, isViewerAdmin bool) {
	recorded, isRead := service.readNamedRun(responseWriter, request, viewerEmail, isViewerAdmin)
	if !isRead {
		return
	}
	held := recorded.TaskRun.HeldCall
	if held == nil {
		service.writeJSON(responseWriter, runHeldCall{})
		return
	}
	service.writeJSON(responseWriter, runHeldCall{
		AwaitedCall: capabilities.AwaitedCall{IsAwaiting: true, ToolName: held.ToolName, SideEffectClass: held.SideEffectClass},
		HoldID:      held.HoldID,
	})
}

func (service *Service) readNamedRun(responseWriter http.ResponseWriter, request *http.Request, viewerEmail string, isViewerAdmin bool) (recordedRunDetail, bool) {
	taskRunID, isNamed := readNamedRunID(responseWriter, request)
	if !isNamed {
		return recordedRunDetail{}, false
	}
	var recorded recordedRunDetail
	isRead := service.readBlueclawRun(responseWriter, request, scopedTaskDetailPath(taskRunID, viewerEmail, isViewerAdmin), &recorded)
	return recorded, isRead
}

func readNamedRunID(responseWriter http.ResponseWriter, request *http.Request) (string, bool) {
	var named namedRunRequest
	if !readRunRequest(responseWriter, request, &named) {
		return "", false
	}
	taskRunID := strings.TrimSpace(named.TaskRunID)
	if taskRunID == "" {
		http.Error(responseWriter, "taskRunID is required", http.StatusBadRequest)
		return "", false
	}
	return taskRunID, true
}

func (service *Service) readBlueclawRun(responseWriter http.ResponseWriter, request *http.Request, blueclawPath string, recorded any) bool {
	blueclawRequest, errorValue := http.NewRequestWithContext(request.Context(), http.MethodGet, strings.TrimRight(service.Configuration.BlueclawBaseURL, "/")+blueclawPath, nil)
	if errorValue != nil {
		http.Error(responseWriter, errorValue.Error(), http.StatusInternalServerError)
		return false
	}
	response, errorValue := service.httpClient().Do(blueclawRequest)
	if errorValue != nil {
		http.Error(responseWriter, "Blueclaw unavailable: "+errorValue.Error(), http.StatusServiceUnavailable)
		return false
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		refusal, _ := io.ReadAll(io.LimitReader(response.Body, 4096))
		http.Error(responseWriter, strings.TrimSpace(string(refusal)), response.StatusCode)
		return false
	}
	if errorValue := json.NewDecoder(response.Body).Decode(recorded); errorValue != nil {
		http.Error(responseWriter, fmt.Sprintf("Blueclaw answered a run that cannot be read: %v", errorValue), http.StatusBadGateway)
		return false
	}
	return true
}

func (service *Service) deleteRun(responseWriter http.ResponseWriter, request *http.Request, viewerEmail string, isViewerAdmin bool) {
	taskRunID, isNamed := readNamedRunID(responseWriter, request)
	if !isNamed {
		return
	}
	service.answerAsBlueclawDid(request.Context(), responseWriter, "/admin/api/run/delete", trustedNamedRunRequest{
		TaskRunID:     taskRunID,
		ViewerEmail:   viewerEmail,
		ViewerIsAdmin: isViewerAdmin,
	})
}
