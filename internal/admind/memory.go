package admind

import (
	"context"
	"encoding/json"
	"io"
	"log"
	"net/http"
	"net/url"
	"strings"
)

type memoryPolicyDocument struct {
	People []memoryPolicyPerson `json:"people"`
}

type memoryPolicyPerson struct {
	PersonID string   `json:"personID"`
	Emails   []string `json:"emails"`
}

func (service *Service) handleMemory(responseWriter http.ResponseWriter, request *http.Request) {
	path := strings.TrimPrefix(request.URL.Path, "/memory/api")
	if request.Method == http.MethodGet && path == "/facts" {
		service.writeUserMemoryRead(responseWriter, request, "/admin/api/memory/facts", "scopeType", "limit", "cursor")
		return
	}
	if request.Method == http.MethodGet && path == "/recall" {
		service.writeUserMemoryRead(responseWriter, request, "/admin/api/memory/recall", "query")
		return
	}
	if request.Method == http.MethodPost && path == "/facts/forget" {
		service.writeUserMemoryMutation(responseWriter, request, "/admin/api/memory/facts/forget")
		return
	}
	if request.Method == http.MethodGet && path == "/schedules" {
		service.writeUserMemorySchedules(responseWriter, request)
		return
	}
	if request.Method == http.MethodPost && path == "/schedules/tool-list" {
		service.writeUserScheduleToolList(responseWriter, request)
		return
	}
	if request.Method == http.MethodPost && path == "/schedules/tool-create" {
		service.writeUserScheduleToolCreate(responseWriter, request)
		return
	}
	if request.Method == http.MethodPost && path == "/schedules/tool-update" {
		service.writeUserScheduleToolUpdate(responseWriter, request)
		return
	}
	if request.Method == http.MethodPost && path == "/schedules/tool-cancel" {
		service.writeUserScheduleToolCancel(responseWriter, request)
		return
	}
	if request.Method == http.MethodPost && path == "/schedules/tool-delete" {
		service.writeUserScheduleToolDelete(responseWriter, request)
		return
	}
	if request.Method == http.MethodPost && path == "/schedules/cancel" {
		service.cancelUserMemorySchedule(responseWriter, request)
		return
	}
	if request.Method == http.MethodPost && path == "/schedules/delete" {
		service.deleteUserMemorySchedule(responseWriter, request)
		return
	}
	if request.Method == http.MethodPost && path == "/schedules/update" {
		service.updateUserMemorySchedule(responseWriter, request)
		return
	}
	http.NotFound(responseWriter, request)
}

// writeUserMemoryRead answers a read of the requester's own memory, passing on
// only the parameters the upstream route takes and naming the reader itself.
func (service *Service) writeUserMemoryRead(responseWriter http.ResponseWriter, request *http.Request, upstreamPath string, passedParameters ...string) {
	actorEmail := service.memoryActorEmail(request)
	if actorEmail == "" {
		http.Error(responseWriter, "memory access required", http.StatusForbidden)
		return
	}
	personID, errorValue := service.resolveMemoryPersonID(request.Context(), actorEmail)
	if errorValue != nil {
		log.Printf("memory read identity resolution failed: %v", errorValue)
		http.Error(responseWriter, "memory identity unavailable", http.StatusBadGateway)
		return
	}
	if personID == "" {
		http.Error(responseWriter, "memory person not found", http.StatusNotFound)
		return
	}

	path := upstreamPath + "?" + memoryReadQuery(request, personID, passedParameters)
	service.answerMemoryAsBlueclawDid(responseWriter, request, http.MethodGet, path, nil, "memory unavailable")
}

func (service *Service) answerMemoryAsBlueclawDid(responseWriter http.ResponseWriter, request *http.Request, method string, path string, body any, unavailable string) {
	status, answer, contentType, errorValue := service.blueclawPassThroughRequest(request.Context(), method, path, body)
	if errorValue != nil || status >= http.StatusInternalServerError {
		log.Printf("memory upstream %s %s failed with status %d: %v", method, request.URL.Path, status, errorValue)
		http.Error(responseWriter, unavailable, http.StatusBadGateway)
		return
	}
	responseWriter.Header().Set("Content-Type", contentType)
	responseWriter.WriteHeader(status)
	_, _ = responseWriter.Write(answer)
}

func (service *Service) writeUserMemoryMutation(responseWriter http.ResponseWriter, request *http.Request, upstreamPath string) {
	actorEmail := service.memoryActorEmail(request)
	if actorEmail == "" {
		http.Error(responseWriter, "memory access required", http.StatusForbidden)
		return
	}
	personID, errorValue := service.resolveMemoryPersonID(request.Context(), actorEmail)
	if errorValue != nil {
		log.Printf("memory mutation identity resolution failed: %v", errorValue)
		http.Error(responseWriter, "memory identity unavailable", http.StatusBadGateway)
		return
	}
	if personID == "" {
		http.Error(responseWriter, "memory person not found", http.StatusNotFound)
		return
	}

	body := map[string]any{}
	if errorValue := json.NewDecoder(request.Body).Decode(&body); errorValue != nil && errorValue != io.EOF {
		http.Error(responseWriter, errorValue.Error(), http.StatusBadRequest)
		return
	}
	body["readerPersonID"] = personID

	service.answerMemoryAsBlueclawDid(responseWriter, request, http.MethodPost, upstreamPath, body, "memory mutation unavailable")
}

func (service *Service) memoryActorEmail(request *http.Request) string {
	if actorEmail := service.webMemberActorEmail(request); actorEmail != "" {
		return actorEmail
	}
	return assertedRequesterEmail(request)
}

func memoryReadQuery(request *http.Request, personID string, passedParameters []string) string {
	query := url.Values{}
	for _, name := range passedParameters {
		if value := strings.TrimSpace(request.URL.Query().Get(name)); value != "" {
			query.Set(name, value)
		}
	}
	query.Set("readerPersonID", personID)
	return query.Encode()
}

func (service *Service) resolveMemoryPersonID(ctx context.Context, actorEmail string) (string, error) {
	actor, found, errorValue := service.resolveUserActorByEmail(ctx, actorEmail)
	if errorValue != nil || !found {
		return "", errorValue
	}
	return actor.UserID, nil
}
