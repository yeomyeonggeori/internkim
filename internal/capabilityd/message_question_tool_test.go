package capabilityd

import (
	"context"
	"encoding/json"
	"net/http"
	"reflect"
	"strings"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

const expenseQuestion = `{"id":"question-1","conversationID":"dm-agent","parentID":"request-1","ask":{"interactionID":"hold-1","kind":"approval","targetExternalID":"` + requesterPubkeyHex + `","options":[
	{"key":"approve","label":"승인","press":{"values":{"note":null,"account":null,"amount":48000},"fields":[{"name":"note"},{"name":"account","choices":["travel","meals"]}]}},
	{"key":"reject","label":"반려","press":{"values":{},"fields":[]}}]}}`

func showingTheMessage(message string) func(*http.Request) (int, string) {
	return func(request *http.Request) (int, string) {
		if strings.HasSuffix(request.URL.Path, "/requester.message.get") {
			return http.StatusOK, `{"message":` + message + `}`
		}
		return answeringChannelsWithTheirMembers(request)
	}
}

func askedInTheMessenger(t *testing.T, message string, awaited capabilities.AwaitedCall) (Service, *standingIn, *standingIn) {
	t.Helper()
	chatd := answeringPerCall(showingTheMessage(message))
	blueclaw := answeringPolicyAndAwaited(awaited)
	return serviceReaching(t, map[gateBackend]*standingIn{
		chatdOverHTTP:    chatd,
		blueclawOverHTTP: blueclaw,
		admindOverHTTP:   answeringPerCall(answeringTheDirectory),
	}), chatd, blueclaw
}

func answered(t *testing.T, service Service, request capabilities.ToolInvokeRequest) capabilities.ToolInvokeResponse {
	t.Helper()
	response, errorValue := service.invokeMessageQuestionAnswerTool(context.Background(), request)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	return response
}

func TestAnAnswerIsWhatPressingTheOptionSends(t *testing.T) {
	service, chatd, blueclaw := askedInTheMessenger(t, expenseQuestion, capabilities.AwaitedCall{IsAwaiting: true, ToolName: "company_metric_record", SideEffectClass: "workspace_write"})

	response := answered(t, service, calledByAnApp(messageQuestionAnswerToolName,
		`{"messageID":"question-1","optionHint":"승인","fields":[{"name":"note","values":["출장"]},{"name":"account","values":["travel"]}]}`, capabilities.PublicPermissionWrite))

	if response.Status != "sent" || !strings.Contains(string(response.Result), `"optionKey":"approve"`) {
		t.Fatalf("expected the answer to be sent, got %+v", response)
	}
	var sent struct {
		ConversationID string `json:"conversationID"`
		ParentID       string `json:"parentID"`
		Body           string `json:"body"`
		SendID         string `json:"sendID"`
		Answer         struct {
			InteractionID string         `json:"interactionID"`
			Key           string         `json:"key"`
			Values        map[string]any `json:"values"`
		} `json:"answer"`
	}
	_ = json.Unmarshal([]byte(askedOf(chatd, "requester.message.send")[0].Body), &sent)
	if sent.ConversationID != "dm-agent" || sent.ParentID != "request-1" || sent.Body != "승인" || sent.SendID == "" {
		t.Fatalf("the answer went out as %+v", sent)
	}
	expectedValues := map[string]any{"note": "출장", "account": []any{"travel"}, "amount": float64(48000)}
	if sent.Answer.InteractionID != "hold-1" || sent.Answer.Key != "approve" || !reflect.DeepEqual(sent.Answer.Values, expectedValues) {
		t.Fatalf("the option was pressed as %+v", sent.Answer)
	}
	expectedPlace := capabilities.ReplyPlace{RequesterPersonID: "person-1", Platform: "buzz", ConversationID: "buzz:dm-agent", ReplyTargetID: "buzz:dm-agent:request-1", IsThread: true}
	var place capabilities.ReplyPlace
	_ = json.Unmarshal([]byte(blueclaw.asked[len(blueclaw.asked)-1].Body), &place)
	if place != expectedPlace {
		t.Fatalf("the ledger was asked about %+v, expected %+v", place, expectedPlace)
	}
}

func TestOnlyAConnectionThatMayDeleteApprovesADeletionByItsOption(t *testing.T) {
	for permission, isSent := range map[string]bool{capabilities.PublicPermissionWrite: false, capabilities.PublicPermissionDelete: true} {
		service, chatd, _ := askedInTheMessenger(t, expenseQuestion, deletionAwaitingApproval)

		response := answered(t, service, calledByAnApp(messageQuestionAnswerToolName, `{"messageID":"question-1","optionHint":"approve"}`, permission))

		sentCount := len(askedOf(chatd, "requester.message.send"))
		if isSent && (response.Status != "sent" || sentCount != 1) {
			t.Fatalf("a connection that may %s was refused: %+v", permission, response)
		}
		if !isSent && (response.ErrorCode != "requester_answer_required" || response.Outcome != capabilities.ToolOutcomeDenied || sentCount != 0) {
			t.Fatalf("a connection that may only %s approved a deletion: %+v", permission, response)
		}
	}
}

func TestTheAgentAnswersNoQuestionForTheRequester(t *testing.T) {
	onAHold := calledByTheAgent(messageQuestionAnswerToolName, `{"messageID":"question-1","optionHint":"approve"}`)
	onAHold.Context.OrderedBy = capabilities.OrderedByHold
	for _, request := range []capabilities.ToolInvokeRequest{calledByTheAgent(messageQuestionAnswerToolName, `{"messageID":"question-1","optionHint":"approve"}`), onAHold} {
		service, chatd, _ := askedInTheMessenger(t, expenseQuestion, capabilities.AwaitedCall{})

		response := answered(t, service, request)

		if response.ErrorCode != "requester_answer_required" || response.Outcome != capabilities.ToolOutcomeDenied || len(chatd.asked) != 0 {
			t.Fatalf("the agent answered in the requester's name: %+v, chatd was asked %+v", response, chatd.asked)
		}
	}
}

func TestAnAnswerThatDoesNotFitTheQuestionSendsNothing(t *testing.T) {
	forAColleague := strings.Replace(expenseQuestion, requesterPubkeyHex, colleaguePubkeyHex, 1)
	settled := strings.Replace(expenseQuestion, `"kind":"approval"`, `"kind":"approval","resolution":{"key":"reject"}`, 1)
	for name, attempt := range map[string]struct {
		message   string
		input     string
		errorCode string
		says      string
	}{
		"put to a colleague":          {forAColleague, `{"messageID":"question-1","optionHint":"approve"}`, "question_for_another_person", "somebody else"},
		"already settled":             {settled, `{"messageID":"question-1","optionHint":"approve"}`, "question_closed", "reject"},
		"not a question":              {`{"id":"question-1","conversationID":"dm-agent"}`, `{"messageID":"question-1","optionHint":"approve"}`, "not_a_question", "message_send"},
		"gone":                        {`null`, `{"messageID":"question-1","optionHint":"approve"}`, "not_found", "question-1"},
		"an option it does not offer": {expenseQuestion, `{"messageID":"question-1","optionHint":"나중에"}`, "option_not_offered", "approve (승인) with fields note, account [travel, meals]; reject (반려)"},
		"a value the card fixed":      {expenseQuestion, `{"messageID":"question-1","optionHint":"approve","fields":[{"name":"amount","values":["1"]}]}`, "invalid_input", "note, account"},
		"a choice it does not offer":  {expenseQuestion, `{"messageID":"question-1","optionHint":"approve","fields":[{"name":"account","values":["gifts"]}]}`, "invalid_input", "travel, meals"},
	} {
		t.Run(name, func(t *testing.T) {
			service, chatd, _ := askedInTheMessenger(t, attempt.message, capabilities.AwaitedCall{})

			response := answered(t, service, calledByAnApp(messageQuestionAnswerToolName, attempt.input, capabilities.PublicPermissionDelete))

			if response.ErrorCode != attempt.errorCode || !strings.Contains(response.Message, attempt.says) {
				t.Fatalf("expected %s saying %q, got %s: %s", attempt.errorCode, attempt.says, response.ErrorCode, response.Message)
			}
			if len(askedOf(chatd, "requester.message.send")) != 0 {
				t.Fatal("something was sent")
			}
		})
	}
}
