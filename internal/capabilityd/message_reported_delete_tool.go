package capabilityd

import (
	"context"
	"encoding/json"
	"strings"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

const (
	messageReportedDeleteToolName   = "message_reported_delete"
	admindReportedMessageDeletePath = "/agent/api/buzz-admin-delete-message"
)

type messageReportedDeleteInput struct {
	ConversationID string `json:"conversationID"`
	MessageID      string `json:"messageID"`
	PersonHint     string `json:"personHint"`
	AuthorKey      string `json:"authorKey"`
}

type reportedMessageDelete struct {
	Email     string `json:"email,omitempty"`
	AuthorKey string `json:"authorKey,omitempty"`
	ChannelID string `json:"channelID"`
	EventID   string `json:"eventID"`
}

func (service Service) invokeMessageReportedDeleteTool(ctx context.Context, request capabilities.ToolInvokeRequest) (capabilities.ToolInvokeResponse, error) {
	var input messageReportedDeleteInput
	if errorValue := json.Unmarshal(request.Input, &input); errorValue != nil {
		return capabilityInvalidInputResponse(request.ToolName, errorValue), nil
	}
	authorEmail, refusal, isRefused := service.authorOfTheReportedMessage(ctx, request, input.PersonHint)
	if isRefused {
		return refusal, nil
	}
	body, _ := json.Marshal(reportedMessageDelete{
		Email:     authorEmail,
		AuthorKey: strings.TrimSpace(input.AuthorKey),
		ChannelID: input.ConversationID,
		EventID:   input.MessageID,
	})
	return service.answerThroughAdmindAsTheRequester(ctx, request, admindReportedMessageDeletePath, body)
}

// authorOfTheReportedMessage names the member who wrote the message while
// they are still in the directory. A member who has left is named by the
// author key alone, which the host matches against the message itself.
func (service Service) authorOfTheReportedMessage(ctx context.Context, request capabilities.ToolInvokeRequest, personHint string) (string, capabilities.ToolInvokeResponse, bool) {
	if strings.TrimSpace(personHint) == "" {
		return "", capabilities.ToolInvokeResponse{}, false
	}
	person, refusal, isRefused := service.personNamedByTheCall(ctx, request)
	return person.Email, refusal, isRefused
}
