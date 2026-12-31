package capabilityd

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"strings"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

// Where a schedule tool is answered, and whether it writes a new schedule. A
// new schedule carries the conversation this turn is happening in and whether
// its requester approved it. Both are facts the runtime holds, so the model is
// never asked for them.
type scheduleToolUpstream struct {
	admindPath      string
	writesASchedule bool
}

var scheduleToolUpstreams = map[string]scheduleToolUpstream{
	"schedule_list":   {admindPath: "/memory/api/schedules/tool-list"},
	"schedule_create": {admindPath: "/memory/api/schedules/tool-create", writesASchedule: true},
	"schedule_update": {admindPath: "/memory/api/schedules/tool-update"},
	"schedule_cancel": {admindPath: "/memory/api/schedules/tool-cancel"},
	"schedule_delete": {admindPath: "/memory/api/schedules/tool-delete"},
}

func (service Service) invokeScheduleTool(ctx context.Context, request capabilities.ToolInvokeRequest) (capabilities.ToolInvokeResponse, error) {
	upstream, isRouted := scheduleToolUpstreams[request.ToolName]
	if !isRouted {
		return capabilities.ToolInvokeResponse{}, fmt.Errorf("schedule tool is not configured: %s", request.ToolName)
	}
	if upstream.writesASchedule {
		conversation, failure, hasFailure := service.conversationAScheduleArrivesIn(ctx, request.Context)
		if hasFailure {
			return platformToolErrorResponse(request.ToolName, failure), nil
		}
		request.Context = conversation
	}
	body, errorValue := scheduleToolBody(request, upstream)
	if errorValue != nil {
		return capabilities.ToolInvokeResponse{}, errorValue
	}
	return service.answerThroughAdmindAsTheRequester(ctx, request, upstream.admindPath, body)
}

func (service Service) conversationAScheduleArrivesIn(ctx context.Context, toolContext capabilities.ToolInvokeContext) (capabilities.ToolInvokeContext, platformToolFailure, bool) {
	if strings.TrimSpace(toolContext.ConversationID) != "" || !isOrderedByTheRequesterDirectly(toolContext) || !service.chatdServesTheMessenger() {
		return toolContext, platformToolFailure{}, false
	}
	requesterPubkeyHex, errorValue := service.requesterKey(ctx, toolContext)
	if errorValue != nil {
		return toolContext, requesterNotAddressable(toolContext, errorValue), true
	}
	var opened chatdOpenedDirectMessage
	if errorValue := service.chatdRequest(ctx, "dm.open", map[string]string{"externalUserID": requesterPubkeyHex}, &opened); errorValue != nil {
		return toolContext, platformToolFailureForError("conversation_resolve", "platform_unavailable", errorValue), true
	}
	toolContext.Platform = service.companyMessenger()
	toolContext.ConversationID = opened.ConversationID
	toolContext.ReplyTargetID = opened.ReplyTargetID
	return toolContext, platformToolFailure{}, false
}

func scheduleToolBody(request capabilities.ToolInvokeRequest, upstream scheduleToolUpstream) ([]byte, error) {
	input := request.Input
	if len(bytes.TrimSpace(input)) == 0 {
		input = json.RawMessage("{}")
	}
	if !upstream.writesASchedule {
		return input, nil
	}
	document := map[string]any{}
	if errorValue := json.Unmarshal(input, &document); errorValue != nil {
		return nil, errorValue
	}
	for field, value := range scheduleDeliveryBinding(request.Context) {
		document[field] = value
	}
	return json.Marshal(document)
}

func scheduleDeliveryBinding(toolContext capabilities.ToolInvokeContext) map[string]string {
	binding := map[string]string{}
	for field, value := range map[string]string{
		"platform":       toolContext.Platform,
		"conversationID": toolContext.ConversationID,
		"replyTargetID":  toolContext.ReplyTargetID,
	} {
		trimmedValue := strings.TrimSpace(value)
		if trimmedValue == "" {
			continue
		}
		binding[field] = trimmedValue
	}
	return binding
}
