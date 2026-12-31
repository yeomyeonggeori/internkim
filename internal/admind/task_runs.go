package admind

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
)

func (service *Service) handleTaskRuns(responseWriter http.ResponseWriter, request *http.Request) {
	viewerEmail := service.webTaskRunActorEmail(request)
	if viewerEmail == "" {
		if service.webActorEmail(request) != "" {
			http.Error(responseWriter, "task run access requires PoC super admin", http.StatusForbidden)
			return
		}
		http.Error(responseWriter, "authentication required", http.StatusUnauthorized)
		return
	}
	isViewerAdmin := service.canManageTaskRuns(request.Context(), viewerEmail)
	switch request.URL.Path {
	case "/runs/api", "/runs/api/":
		service.proxyScopedTaskList(responseWriter, request, viewerEmail, isViewerAdmin)
	case "/runs/api/detail":
		service.proxyScopedTaskDetail(responseWriter, request, viewerEmail, isViewerAdmin)
	case runListPath:
		service.listRuns(responseWriter, request, viewerEmail, isViewerAdmin)
	case runDetailPath:
		service.getRun(responseWriter, request, viewerEmail, isViewerAdmin)
	case runHeldCallPath:
		service.getHeldCall(responseWriter, request, viewerEmail, isViewerAdmin)
	case runDeletePath:
		service.deleteRun(responseWriter, request, viewerEmail, isViewerAdmin)
	case "/runs/api/approve":
		service.proxyScopedTaskApproval(responseWriter, request, viewerEmail, isViewerAdmin)
	case "/runs/api/retry":
		service.proxyScopedTaskRetry(responseWriter, request, viewerEmail, isViewerAdmin)
	case "/runs/api/stop":
		service.stopScopedTaskRun(responseWriter, request, viewerEmail, isViewerAdmin)
	case "/runs/api/session/stop":
		service.stopScopedSession(responseWriter, request, viewerEmail, isViewerAdmin)
	case runContentRequestPath:
		service.askForRunContent(responseWriter, request, viewerEmail, isViewerAdmin)
	case runContentDecidePath:
		service.decideOnRunContent(responseWriter, request, viewerEmail, isViewerAdmin)
	default:
		if request.Method == http.MethodDelete && strings.HasPrefix(request.URL.Path, "/runs/api/") {
			service.proxyScopedTaskDelete(responseWriter, request, viewerEmail, isViewerAdmin)
			return
		}
		http.NotFound(responseWriter, request)
	}
}

type trustedNamedRunRequest struct {
	TaskRunID     string `json:"taskRunID"`
	ViewerEmail   string `json:"viewerEmail"`
	ViewerIsAdmin bool   `json:"viewerIsAdmin"`
}

func (service *Service) proxyScopedTaskRetry(responseWriter http.ResponseWriter, request *http.Request, viewerEmail string, isViewerAdmin bool) {
	taskRunID, isNamed := readNamedRunID(responseWriter, request)
	if !isNamed {
		return
	}
	blueclawRequest := trustedNamedRunRequest{
		TaskRunID:     taskRunID,
		ViewerEmail:   viewerEmail,
		ViewerIsAdmin: isViewerAdmin,
	}
	service.answerAsBlueclawDid(request.Context(), responseWriter, "/admin/api/run/retry", blueclawRequest)
}

func (service *Service) answerAsBlueclawDid(ctx context.Context, responseWriter http.ResponseWriter, blueclawPath string, body any) {
	status, responseBody, contentType, errorValue := service.blueclawPassThroughRequest(ctx, http.MethodPost, blueclawPath, body)
	if errorValue != nil {
		http.Error(responseWriter, errorValue.Error(), http.StatusServiceUnavailable)
		return
	}
	if contentType != "" {
		responseWriter.Header().Set("Content-Type", contentType)
	}
	responseWriter.WriteHeader(status)
	_, _ = responseWriter.Write(responseBody)
}

func (service *Service) blueclawPassThroughRequest(ctx context.Context, method string, blueclawPath string, body any) (int, []byte, string, error) {
	document, errorValue := json.Marshal(body)
	if errorValue != nil {
		return 0, nil, "", errorValue
	}
	requestURL := strings.TrimRight(service.Configuration.BlueclawBaseURL, "/") + blueclawPath
	blueclawRequest, errorValue := http.NewRequestWithContext(ctx, method, requestURL, strings.NewReader(string(document)))
	if errorValue != nil {
		return 0, nil, "", errorValue
	}
	blueclawRequest.Header.Set("Content-Type", "application/json")
	response, errorValue := service.httpClient().Do(blueclawRequest)
	if errorValue != nil {
		return 0, nil, "", fmt.Errorf("Blueclaw %s unavailable: %w", blueclawPath, errorValue)
	}
	defer response.Body.Close()
	responseBody, errorValue := io.ReadAll(io.LimitReader(response.Body, 4<<20))
	if errorValue != nil {
		return 0, nil, "", fmt.Errorf("reading Blueclaw %s response: %w", blueclawPath, errorValue)
	}
	return response.StatusCode, responseBody, response.Header.Get("Content-Type"), nil
}

func (service *Service) proxyScopedTaskList(responseWriter http.ResponseWriter, request *http.Request, viewerEmail string, isViewerAdmin bool) {
	if request.Method != http.MethodGet {
		http.NotFound(responseWriter, request)
		return
	}
	isViewerScoped, isRequesterValid := ownRunsRequested(request.URL.Query())
	if !isRequesterValid {
		http.Error(responseWriter, "requester takes only \"me\"", http.StatusBadRequest)
		return
	}
	query := url.Values{}
	if status := strings.TrimSpace(request.URL.Query().Get("status")); status != "" {
		query.Set("status", status)
	}
	if limit := strings.TrimSpace(request.URL.Query().Get("limit")); limit != "" {
		query.Set("limit", limit)
	}
	if offset := strings.TrimSpace(request.URL.Query().Get("offset")); offset != "" {
		query.Set("offset", offset)
	}
	if includeTotal := strings.TrimSpace(request.URL.Query().Get("includeTotal")); includeTotal != "" {
		query.Set("includeTotal", includeTotal)
	}
	if includeCost := strings.TrimSpace(request.URL.Query().Get("includeCost")); includeCost != "" {
		query.Set("includeCost", includeCost)
	}
	if dailyCostTaskRunLimit := strings.TrimSpace(request.URL.Query().Get("dailyCostTaskRunLimit")); dailyCostTaskRunLimit != "" {
		query.Set("dailyCostTaskRunLimit", dailyCostTaskRunLimit)
	}
	query.Set("viewerEmail", viewerEmail)
	query.Set("viewerIsAdmin", strconv.FormatBool(isViewerAdmin && !isViewerScoped))
	var taskRunResponse any
	if errorValue := service.blueclawJSONRequest(request.Context(), http.MethodGet, "/admin/api/run?"+query.Encode(), nil, &taskRunResponse); errorValue != nil {
		http.Error(responseWriter, errorValue.Error(), http.StatusBadGateway)
		return
	}
	service.writeJSON(responseWriter, taskRunResponse)
}

const ownRunsRequester = "me"

func ownRunsRequested(query url.Values) (bool, bool) {
	if !query.Has("requester") {
		return false, true
	}
	requester := strings.TrimSpace(query.Get("requester"))
	return requester == ownRunsRequester, requester == ownRunsRequester
}

func (service *Service) proxyScopedTaskDetail(responseWriter http.ResponseWriter, request *http.Request, viewerEmail string, isViewerAdmin bool) {
	if request.Method != http.MethodGet {
		http.NotFound(responseWriter, request)
		return
	}
	taskRunID := strings.TrimSpace(request.URL.Query().Get("taskRunID"))
	if taskRunID == "" {
		http.Error(responseWriter, "taskRunID is required", http.StatusBadRequest)
		return
	}
	var detail map[string]any
	path := scopedTaskDetailPath(taskRunID, viewerEmail, isViewerAdmin)
	if errorValue := service.blueclawJSONRequest(request.Context(), http.MethodGet, path, nil, &detail); errorValue != nil {
		http.Error(responseWriter, errorValue.Error(), http.StatusBadGateway)
		return
	}
	inlineLLMFailureEvidence(service.Configuration.BlueclawWorkspacePath, detail, isViewerAdmin)
	service.writeJSON(responseWriter, detail)
}

func (service *Service) proxyAdminOnlyRunsRead(responseWriter http.ResponseWriter, request *http.Request, viewerEmail string, isViewerAdmin bool, blueclawPath string, forwardedNames ...string) {
	if request.Method != http.MethodGet {
		http.NotFound(responseWriter, request)
		return
	}
	if !isViewerAdmin {
		http.Error(responseWriter, "only an admin can read what the agent was sent", http.StatusForbidden)
		return
	}
	query := viewerQuery(viewerEmail, isViewerAdmin)
	for _, name := range forwardedNames {
		if value := strings.TrimSpace(request.URL.Query().Get(name)); value != "" {
			query.Set(name, value)
		}
	}
	service.answerBlueclawRead(request.Context(), responseWriter, blueclawPath+"?"+query.Encode())
}

func (service *Service) answerBlueclawRead(ctx context.Context, responseWriter http.ResponseWriter, blueclawPath string) {
	blueclawRequest, errorValue := http.NewRequestWithContext(ctx, http.MethodGet, strings.TrimRight(service.Configuration.BlueclawBaseURL, "/")+blueclawPath, nil)
	if errorValue != nil {
		http.Error(responseWriter, errorValue.Error(), http.StatusInternalServerError)
		return
	}
	response, errorValue := service.httpClient().Do(blueclawRequest)
	if errorValue != nil {
		http.Error(responseWriter, "Blueclaw unavailable: "+errorValue.Error(), http.StatusServiceUnavailable)
		return
	}
	defer response.Body.Close()
	responseWriter.Header().Set("Content-Type", response.Header.Get("Content-Type"))
	responseWriter.WriteHeader(response.StatusCode)
	_, _ = io.Copy(responseWriter, response.Body)
}

func viewerQuery(viewerEmail string, isViewerAdmin bool) url.Values {
	query := url.Values{}
	query.Set("viewerEmail", viewerEmail)
	query.Set("viewerIsAdmin", strconv.FormatBool(isViewerAdmin))
	return query
}

func scopedTaskDetailPath(taskRunID string, viewerEmail string, isViewerAdmin bool) string {
	query := viewerQuery(viewerEmail, isViewerAdmin)
	query.Set("taskRunID", taskRunID)
	return "/admin/api/run/detail?" + query.Encode()
}

type taskApprovalRequest struct {
	TaskRunID string `json:"taskRunID"`
	HoldID    string `json:"holdID"`
	Decision  string `json:"decision"`
}

type trustedTaskApprovalRequest struct {
	TaskRunID     string `json:"taskRunID"`
	HoldID        string `json:"holdID,omitempty"`
	Decision      string `json:"decision"`
	ApproverEmail string `json:"approverEmail"`
}

func (service *Service) proxyScopedTaskApproval(responseWriter http.ResponseWriter, request *http.Request, viewerEmail string, isViewerAdmin bool) {
	if request.Method != http.MethodPost {
		http.NotFound(responseWriter, request)
		return
	}
	var approvalRequest taskApprovalRequest
	if json.NewDecoder(request.Body).Decode(&approvalRequest) != nil {
		http.Error(responseWriter, "invalid task approval request", http.StatusBadRequest)
		return
	}
	taskRunID := strings.TrimSpace(approvalRequest.TaskRunID)
	if taskRunID == "" {
		http.Error(responseWriter, "taskRunID is required", http.StatusBadRequest)
		return
	}
	if !service.taskRunIsVisibleToViewer(request.Context(), taskRunID, viewerEmail, isViewerAdmin) {
		http.Error(responseWriter, "task run not found", http.StatusNotFound)
		return
	}
	service.answerAsBlueclawDid(request.Context(), responseWriter, "/admin/api/run/approve", trustedTaskApprovalRequest{
		TaskRunID:     taskRunID,
		HoldID:        strings.TrimSpace(approvalRequest.HoldID),
		Decision:      strings.TrimSpace(approvalRequest.Decision),
		ApproverEmail: viewerEmail,
	})
}

func (service *Service) taskRunIsVisibleToViewer(ctx context.Context, taskRunID string, viewerEmail string, isViewerAdmin bool) bool {
	var detail map[string]any
	path := scopedTaskDetailPath(taskRunID, viewerEmail, isViewerAdmin)
	return service.blueclawJSONRequest(ctx, http.MethodGet, path, nil, &detail) == nil
}

func (service *Service) proxyScopedTaskDelete(responseWriter http.ResponseWriter, request *http.Request, viewerEmail string, isViewerAdmin bool) {
	taskRunID := strings.TrimSpace(strings.TrimPrefix(request.URL.Path, "/runs/api/"))
	if taskRunID == "" {
		http.Error(responseWriter, "taskRunID is required", http.StatusBadRequest)
		return
	}
	blueclawRequest := map[string]any{
		"taskRunID":     taskRunID,
		"viewerEmail":   viewerEmail,
		"viewerIsAdmin": isViewerAdmin,
	}
	var deleteResponse any
	if errorValue := service.blueclawJSONRequest(request.Context(), http.MethodPost, "/admin/api/run/delete", blueclawRequest, &deleteResponse); errorValue != nil {
		http.Error(responseWriter, errorValue.Error(), http.StatusBadGateway)
		return
	}
	if deleteResponse == nil {
		deleteResponse = map[string]any{
			"status":    "deleted",
			"taskRunID": taskRunID,
		}
	}
	service.writeJSON(responseWriter, deleteResponse)
}
