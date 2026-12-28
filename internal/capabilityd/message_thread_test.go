package capabilityd

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

const (
	threadRequesterPubkey = "2222222222222222222222222222222222222222222222222222222222222222"
	threadAgentPubkey     = "3333333333333333333333333333333333333333333333333333333333333333"
	agentRoom             = "room-with-the-agent"
	generalChannel        = "channel-general"
)

type threadStandIn struct {
	awaited     capabilities.AwaitedCall
	placesAsked []capabilities.ReplyPlace
	sentAsked   []directoryDirectMessageRequest
	chatdPosts  map[string]map[string]any
}

func (standIn *threadStandIn) nothingWasSent() bool {
	return len(standIn.sentAsked) == 0 && len(standIn.chatdPosts) == 0
}

func threadStandInService(t *testing.T, standIn *threadStandIn) Service {
	t.Helper()
	standIn.chatdPosts = map[string]map[string]any{}
	messages := map[string]chatdMessageSearchCandidate{
		"question":        {MessageID: "question", ChannelID: agentRoom, RootMessageID: "request"},
		"request":         {MessageID: "request", ChannelID: agentRoom},
		"general-message": {MessageID: "general-message", ChannelID: generalChannel},
	}
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		writer.Header().Set("Content-Type", "application/json")
		switch capability := strings.TrimPrefix(request.URL.Path, "/v1/platform/buzz/"); capability {
		case capabilities.AwaitedCallPath:
			var place capabilities.ReplyPlace
			_ = json.NewDecoder(request.Body).Decode(&place)
			standIn.placesAsked = append(standIn.placesAsked, place)
			_ = json.NewEncoder(writer).Encode(standIn.awaited)
		case "/admin/api/directory/buzz-key":
			_ = json.NewEncoder(writer).Encode(map[string]string{"pubkeyHex": threadRequesterPubkey})
		case "/admin/api/directory/direct-message":
			var sent directoryDirectMessageRequest
			_ = json.NewDecoder(request.Body).Decode(&sent)
			standIn.sentAsked = append(standIn.sentAsked, sent)
			_ = json.NewEncoder(writer).Encode(map[string]string{"channelID": agentRoom, "messageID": "sent-as-requester"})
		case "message.search":
			var asked chatdMessageSearchRequest
			_ = json.NewDecoder(request.Body).Decode(&asked)
			found := []chatdMessageSearchCandidate{}
			for _, messageID := range asked.MessageIDs {
				if message, isKnown := messages[messageID]; isKnown {
					found = append(found, message)
				}
			}
			_ = json.NewEncoder(writer).Encode(chatdMessageSearchResponse{Candidates: found})
		case "identity.self":
			_ = json.NewEncoder(writer).Encode(map[string]string{"pubkeyHex": threadAgentPubkey, "name": "김인턴"})
		case "requester.conversations.list":
			_ = json.NewEncoder(writer).Encode(map[string]any{"conversations": append(conversationsOf(messageSendChannelTestChannels()), requesterConversation{
				ID: agentRoom, Kind: "dm", ParticipantExternalIDs: []string{threadRequesterPubkey, threadAgentPubkey},
			})})
		case "requester.message.send", "message.post":
			var fields map[string]any
			_ = json.NewDecoder(request.Body).Decode(&fields)
			standIn.chatdPosts[capability] = fields
			_ = json.NewEncoder(writer).Encode(map[string]string{"id": "posted", "messageID": "posted"})
		default:
			t.Errorf("unexpected request %s %s", request.Method, request.URL.Path)
		}
	}))
	t.Cleanup(server.Close)
	return Service{Configuration: Configuration{ChatdEndpoint: server.URL, ChatdPlatform: "buzz", AdmindBaseURL: server.URL, BlueclawBaseURL: server.URL}}
}

func sentByAnApp(t *testing.T, service Service, permission string, input string) capabilities.ToolInvokeResponse {
	t.Helper()
	return sentThrough(t, service, capabilities.ToolInvokeRequest{
		ToolName: "message_send",
		Input:    json.RawMessage(input),
		Actor:    capabilities.ActorContext{Scopes: []string{capabilities.PublicPermissionRead, permission}},
		Context:  capabilities.ToolInvokeContext{RequesterPersonID: "person-1", RequesterEmail: "sample@example.com", OrderedBy: capabilities.OrderedByRequester},
	})
}

func sentByTheAgentInItsConversation(t *testing.T, service Service, input string) capabilities.ToolInvokeResponse {
	t.Helper()
	return sentThrough(t, service, capabilities.ToolInvokeRequest{
		ToolName: "message_send",
		Input:    json.RawMessage(input),
		Context: capabilities.ToolInvokeContext{
			RequesterPersonID: "person-1", RequesterEmail: "sample@example.com", RequesterPlatformUserID: threadRequesterPubkey,
			ConversationID: "buzz:" + agentRoom, ConversationType: "direct", ChannelID: agentRoom, ReplyTargetID: "buzz:" + agentRoom + ":another-request",
		},
	})
}

func sentThrough(t *testing.T, service Service, request capabilities.ToolInvokeRequest) capabilities.ToolInvokeResponse {
	t.Helper()
	response, errorValue := service.invokePlatformMessageTool(t.Context(), request)
	if errorValue != nil {
		t.Fatalf("message_send failed outright: %v", errorValue)
	}
	return response
}

var deletionAwaitingApproval = capabilities.AwaitedCall{IsAwaiting: true, ToolName: "message_delete", SideEffectClass: "destructive"}

func TestAReplyFromAnAppLandsInTheThreadOfTheMessageItNames(t *testing.T) {
	standIn := &threadStandIn{}
	service := threadStandInService(t, standIn)

	response := sentByAnApp(t, service, capabilities.PublicPermissionWrite, `{"targetType":"directMessage","replyToMessageID":"question","message":"좋은데 제목만 바꿔줘"}`)

	if response.Status != "sent" || len(standIn.sentAsked) != 1 {
		t.Fatalf("the reply was not sent once: %+v %+v", response, standIn.sentAsked)
	}
	if expected := (messageThread{ChannelID: agentRoom, RootMessageID: "request"}); standIn.sentAsked[0].Thread != expected {
		t.Fatalf("the reply went to %+v, expected %+v", standIn.sentAsked[0].Thread, expected)
	}
	expectedPlace := capabilities.ReplyPlace{RequesterPersonID: "person-1", Platform: "buzz", ConversationID: "buzz:" + agentRoom, ReplyTargetID: "buzz:" + agentRoom + ":request", IsThread: true}
	if !reflect.DeepEqual(standIn.placesAsked, []capabilities.ReplyPlace{expectedPlace}) {
		t.Fatalf("the ledger was asked about %+v, expected %+v", standIn.placesAsked, expectedPlace)
	}
}

func TestOnlyAnAppThatMayDeleteApprovesADeletion(t *testing.T) {
	for permission, isSent := range map[string]bool{capabilities.PublicPermissionWrite: false, capabilities.PublicPermissionDelete: true} {
		for _, input := range []string{
			`{"targetType":"directMessage","replyToMessageID":"question","message":"승인"}`,
			`{"targetType":"directMessage","message":"승인"}`,
			`{"targetType":"channel","channelName":"general","replyToMessageID":"general-message","sender":"requester","message":"승인"}`,
		} {
			standIn := &threadStandIn{awaited: deletionAwaitingApproval}
			service := threadStandInService(t, standIn)

			response := sentByAnApp(t, service, permission, input)

			if isSent && response.Status != "sent" {
				t.Fatalf("an app that may %s sending %s was refused: %+v", permission, input, response)
			}
			if !isSent && (response.ErrorCode != "requester_answer_required" || response.Outcome != capabilities.ToolOutcomeDenied || !standIn.nothingWasSent()) {
				t.Fatalf("an app that may %s sent %s for the requester: %+v", permission, input, response)
			}
		}
	}
}

func TestTheAgentNeverAnswersItsOwnQuestionInTheRequestersName(t *testing.T) {
	standIn := &threadStandIn{awaited: capabilities.AwaitedCall{IsAwaiting: true, ToolName: "ask_input", SideEffectClass: "approval"}}
	service := threadStandInService(t, standIn)

	response := sentByTheAgentInItsConversation(t, service, `{"targetType":"currentChannel","sender":"requester","message":"승인"}`)

	if response.ErrorCode != "requester_answer_required" || !standIn.nothingWasSent() {
		t.Fatalf("the agent answered as the requester: %+v", response)
	}
}

func TestTheAgentRepliesInAThreadUnderItsOwnName(t *testing.T) {
	for input, expectedThread := range map[string]string{
		`{"targetType":"directMessage","replyToMessageID":"question","message":"확인했습니다"}`:                          "buzz:" + agentRoom + ":request",
		`{"targetType":"channel","channelName":"general","replyToMessageID":"general-message","message":"확인했습니다"}`: "buzz:" + generalChannel + ":general-message",
	} {
		standIn := &threadStandIn{awaited: deletionAwaitingApproval}
		service := threadStandInService(t, standIn)

		response := sentByTheAgentInItsConversation(t, service, input)

		if response.Status != "sent" || standIn.chatdPosts["message.post"]["threadID"] != expectedThread || len(standIn.sentAsked) != 0 {
			t.Fatalf("%s answered %+v and posted %+v, expected the agent's own reply in %s", input, response, standIn.chatdPosts, expectedThread)
		}
	}
}

func TestAChannelReplyAsTheRequesterCarriesTheThread(t *testing.T) {
	standIn := &threadStandIn{}
	service := threadStandInService(t, standIn)

	response := sentByAnApp(t, service, capabilities.PublicPermissionWrite, `{"targetType":"channel","channelName":"general","replyToMessageID":"general-message","sender":"requester","message":"네"}`)

	sent := standIn.chatdPosts["requester.message.send"]
	if response.Status != "sent" || sent["parentID"] != "general-message" || sent["conversationID"] != generalChannel {
		t.Fatalf("the reply answered %+v and was sent as %+v", response, sent)
	}
}

func TestAReplyNamingAMessageFromAnotherPlaceIsNotSent(t *testing.T) {
	for input, expectedCode := range map[string]string{
		`{"targetType":"channel","channelName":"general","replyToMessageID":"question","message":"네"}`:                      "thread_elsewhere",
		`{"targetType":"channel","channelName":"general","replyToMessageID":"question","sender":"requester","message":"네"}`: "thread_elsewhere",
		`{"targetType":"channel","channelName":"general","replyToMessageID":"never-written","message":"네"}`:                 "not_found",
		`{"targetType":"currentThread","replyToMessageID":"question","message":"네"}`:                                        "invalid_input",
		`{"targetType":"directMessage","personHints":["이샘플"],"replyToMessageID":"question","message":"네"}`:                  "invalid_input",
	} {
		standIn := &threadStandIn{}
		service := threadStandInService(t, standIn)

		response := sentByAnApp(t, service, capabilities.PublicPermissionWrite, input)

		if response.ErrorCode != expectedCode || !standIn.nothingWasSent() {
			t.Fatalf("%s answered %s, expected %s with nothing sent", input, response.ErrorCode, expectedCode)
		}
	}
}
