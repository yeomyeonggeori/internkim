package capabilityd

import (
	"context"
	"encoding/json"
	"strings"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

const messageQuestionAnswerToolName = "message_question_answer"

type messageQuestionAnswerInput struct {
	MessageID  string                       `json:"messageID"`
	OptionHint string                       `json:"optionHint"`
	Fields     []messageQuestionFieldFilled `json:"fields"`
}

type messageQuestionAnswerResult struct {
	MessageID         string `json:"messageID"`
	QuestionMessageID string `json:"questionMessageID"`
	ConversationID    string `json:"conversationID"`
	OptionKey         string `json:"optionKey"`
	OptionLabel       string `json:"optionLabel"`
}

func (service Service) invokeMessageQuestionAnswerTool(ctx context.Context, request capabilities.ToolInvokeRequest) (capabilities.ToolInvokeResponse, error) {
	if response, isDenied := service.authorizePlatformMessageTool(ctx, request); isDenied {
		return response, nil
	}
	if !isOrderedByTheRequesterDirectly(request.Context) {
		return platformToolDeniedResponse(request.ToolName, platformToolStaticFailure("requester_answer_required", "authorization",
			"a question is answered by the person it was put to, never by the agent for them, so nothing was sent")), nil
	}
	var input messageQuestionAnswerInput
	if errorValue := json.Unmarshal(request.Input, &input); errorValue != nil {
		return platformToolErrorResponse(request.ToolName, platformToolStaticFailure("invalid_input", "input_decode", errorValue.Error())), nil
	}
	requesterPubkeyHex, response, isRefused := service.requesterMessengerKey(ctx, request)
	if isRefused {
		return response, nil
	}
	asking, failure, hasFailure := service.messageTheRequesterReads(ctx, requesterPubkeyHex, strings.TrimSpace(input.MessageID))
	if !hasFailure {
		failure, hasFailure = questionNotOpenTo(asking, requesterPubkeyHex)
	}
	if hasFailure {
		return platformToolErrorResponse(request.ToolName, failure), nil
	}
	return service.answerQuestion(ctx, request, requesterPubkeyHex, asking, input)
}

func questionNotOpenTo(asking requesterMessage, requesterPubkeyHex string) (platformToolFailure, bool) {
	question := asking.Ask
	if question == nil {
		return platformToolStaticFailure("not_a_question", "message_lookup",
			"message "+asking.ID+" is not a question the agent asked; answer it in words with message_send and replyToMessageID"), true
	}
	if !strings.EqualFold(question.TargetExternalID, requesterPubkeyHex) {
		return platformToolStaticFailure("question_for_another_person", "authorization",
			"that question was put to somebody else, and only they answer it"), true
	}
	if question.Resolution != nil {
		return platformToolStaticFailure("question_closed", "message_lookup",
			"that question is closed; it was settled with: "+firstNonEmpty(question.Resolution.Key, "no option")), true
	}
	return platformToolFailure{}, false
}

func (service Service) answerQuestion(ctx context.Context, request capabilities.ToolInvokeRequest, requesterPubkeyHex string, asking requesterMessage, input messageQuestionAnswerInput) (capabilities.ToolInvokeResponse, error) {
	option, errorValue := asking.Ask.optionNamed(input.OptionHint)
	if errorValue != nil {
		return platformToolErrorResponse(request.ToolName, platformToolStaticFailure("option_not_offered", "input_decode", errorValue.Error())), nil
	}
	values, errorValue := option.valuesFilledIn(input.Fields)
	if errorValue != nil {
		return platformToolErrorResponse(request.ToolName, platformToolStaticFailure("invalid_input", "input_decode", errorValue.Error())), nil
	}
	place := messageThread{ChannelID: asking.ConversationID, RootMessageID: asking.ParentID}
	if refusal, isRefused := service.refusalToAnswerForTheRequester(ctx, request, place); isRefused {
		return refusal, nil
	}
	answerID, failure, hasFailure := service.sendAsTheRequester(ctx, requesterPubkeyHex, questionAnswerFields(request.Context, asking, option, values))
	if hasFailure {
		return platformToolErrorResponse(request.ToolName, failure), nil
	}
	return platformToolSuccessResponse(request.ToolName, "sent", messageQuestionAnswerResult{
		MessageID:         answerID,
		QuestionMessageID: asking.ID,
		ConversationID:    asking.ConversationID,
		OptionKey:         option.Key,
		OptionLabel:       option.Label,
	})
}

func questionAnswerFields(toolContext capabilities.ToolInvokeContext, asking requesterMessage, option messageQuestionOption, values map[string]any) map[string]any {
	answer := map[string]any{"interactionID": asking.Ask.InteractionID, "key": option.Key}
	if len(values) > 0 {
		answer["values"] = values
	}
	fields := map[string]any{
		"conversationID": asking.ConversationID,
		"body":           firstNonEmpty(option.Label, option.Key),
		"answer":         answer,
		"sendID":         sendIDOfTheRequester(toolContext, "answer:"+asking.Ask.InteractionID+":"+option.Key),
	}
	if asking.ParentID != "" {
		fields["parentID"] = asking.ParentID
	}
	return fields
}
