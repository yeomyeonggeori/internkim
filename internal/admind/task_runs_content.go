package admind

import (
	"encoding/json"
	"net/http"
	"net/url"
	"strings"
)

const (
	runContentRequestPath = "/runs/api/content/request"
	runContentDecidePath  = "/runs/api/content/decide"
)

type runContentRequest struct {
	TaskRunID string `json:"taskRunID"`
}

type trustedRunContentRequest struct {
	runContentRequest
	ViewerEmail   string `json:"viewerEmail"`
	ViewerIsAdmin bool   `json:"viewerIsAdmin"`
	PageURL       string `json:"pageURL,omitempty"`
}

type runContentDecision struct {
	runContentRequest
	ReaderPersonID string `json:"readerPersonID"`
	IsShared       *bool  `json:"isShared"`
}

type trustedRunContentDecision struct {
	runContentDecision
	ViewerEmail   string `json:"viewerEmail"`
	ViewerIsAdmin bool   `json:"viewerIsAdmin"`
}

func (service *Service) askForRunContent(responseWriter http.ResponseWriter, request *http.Request, viewerEmail string, isViewerAdmin bool) {
	var asked runContentRequest
	if !decodePosted(responseWriter, request, &asked) {
		return
	}
	service.answerAsBlueclawDid(request.Context(), responseWriter, "/admin/api/run/content/request", trustedRunContentRequest{asked, viewerEmail, isViewerAdmin, service.runPageURL(asked.TaskRunID)})
}

func (service *Service) runPageURL(taskRunID string) string {
	appURL := strings.TrimRight(strings.TrimSpace(service.Configuration.CentralPlaneAppURL), "/")
	if appURL == "" {
		return ""
	}
	return appURL + "/runs/" + url.PathEscape(strings.TrimSpace(taskRunID))
}

func (service *Service) decideOnRunContent(responseWriter http.ResponseWriter, request *http.Request, viewerEmail string, isViewerAdmin bool) {
	var decided runContentDecision
	if !decodePosted(responseWriter, request, &decided) {
		return
	}
	service.answerAsBlueclawDid(request.Context(), responseWriter, "/admin/api/run/content/answer", trustedRunContentDecision{decided, viewerEmail, isViewerAdmin})
}

func decodePosted(responseWriter http.ResponseWriter, request *http.Request, document any) bool {
	if request.Method != http.MethodPost {
		http.NotFound(responseWriter, request)
		return false
	}
	if json.NewDecoder(request.Body).Decode(document) != nil {
		http.Error(responseWriter, "that is not a request this device can read", http.StatusBadRequest)
		return false
	}
	return true
}
