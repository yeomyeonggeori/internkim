package admind

import (
	"context"
	"encoding/json"
	"net/http"
	"net/url"
	"strings"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

const agentAPIPlatform = "api"

type agentMessageRequest struct {
	ConversationID string `json:"conversationID"`
	MessageID      string `json:"messageID"`
	Message        string `json:"message"`
}

type agentInboundEvent struct {
	ConversationID string `json:"conversationID"`
	MessageID      string `json:"messageID"`
	SenderID       string `json:"senderID"`
	ReplyTargetID  string `json:"replyTargetID"`
	Prompt         string `json:"prompt"`
}

func (service *Service) handleAgentMessage(responseWriter http.ResponseWriter, request *http.Request, actor publicToolGatewayActor) {
	if !capabilities.ReachesPublicPermission(actor.Actor.Scopes, capabilities.PublicPermissionWrite) {
		http.Error(responseWriter, "write permission required", http.StatusForbidden)
		return
	}
	var payload agentMessageRequest
	if errorValue := decodeOptionalJSONBody(request.Body, &payload); errorValue != nil {
		http.Error(responseWriter, errorValue.Error(), http.StatusBadRequest)
		return
	}
	if strings.TrimSpace(payload.Message) == "" {
		http.Error(responseWriter, "message is required", http.StatusBadRequest)
		return
	}
	conversationID := conversationOf(actor, firstNonEmpty(strings.TrimSpace(payload.ConversationID), randomHex(8)))
	messageID := firstNonEmpty(strings.TrimSpace(payload.MessageID), "api_"+randomHex(12))
	event := agentInboundEvent{
		ConversationID: conversationID,
		MessageID:      messageID,
		SenderID:       actor.Actor.Email,
		ReplyTargetID:  conversationID,
		Prompt:         payload.Message,
	}
	awaited, errorValue := service.callAwaitingAgentMessage(request.Context(), actor, event)
	if errorValue != nil {
		http.Error(responseWriter, errorValue.Error(), http.StatusBadGateway)
		return
	}
	if !awaited.MayBeAnsweredWith(actor.Actor.Scopes) {
		http.Error(responseWriter, awaited.RefusalToAnswer(), http.StatusForbidden)
		return
	}
	var result json.RawMessage
	if errorValue := service.blueclawJSONRequest(request.Context(), http.MethodPost, "/connectors/"+agentAPIPlatform+"/events", event, &result); errorValue != nil {
		http.Error(responseWriter, errorValue.Error(), http.StatusBadGateway)
		return
	}
	service.writeJSON(responseWriter, map[string]any{
		"conversationID": conversationID,
		"messageID":      messageID,
		"result":         result,
	})
}

func conversationOf(actor publicToolGatewayActor, named string) string {
	own := "dm:" + agentAPIPlatform + ":" + actor.Actor.PersonID + ":"
	if strings.HasPrefix(named, own) {
		return named
	}
	return own + named
}

func (service *Service) callAwaitingAgentMessage(ctx context.Context, actor publicToolGatewayActor, event agentInboundEvent) (capabilities.AwaitedCall, error) {
	place := capabilities.ReplyPlace{
		RequesterPersonID: actor.Actor.PersonID,
		Platform:          agentAPIPlatform,
		ConversationID:    event.ConversationID,
		ReplyTargetID:     event.ReplyTargetID,
	}
	var awaited capabilities.AwaitedCall
	return awaited, service.blueclawJSONRequest(ctx, http.MethodPost, capabilities.AwaitedCallPath, place, &awaited)
}

func (service *Service) handleAgentReplies(responseWriter http.ResponseWriter, request *http.Request, actor publicToolGatewayActor) {
	if !capabilities.ReachesPublicPermission(actor.Actor.Scopes, capabilities.PublicPermissionWrite) {
		http.Error(responseWriter, "write permission required", http.StatusForbidden)
		return
	}
	conversationID := strings.TrimSpace(request.URL.Query().Get("conversationID"))
	if conversationID == "" {
		http.Error(responseWriter, "conversationID is required", http.StatusBadRequest)
		return
	}
	var replies json.RawMessage
	path := "/agent/api/replies?conversationID=" + url.QueryEscape(conversationOf(actor, conversationID))
	if errorValue := service.blueclawJSONRequest(request.Context(), http.MethodGet, path, nil, &replies); errorValue != nil {
		http.Error(responseWriter, errorValue.Error(), http.StatusBadGateway)
		return
	}
	service.writeJSON(responseWriter, replies)
}
