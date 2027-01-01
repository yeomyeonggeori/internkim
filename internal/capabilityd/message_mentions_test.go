package capabilityd

import (
	"encoding/json"
	"net/http"
	"os"
	"reflect"
	"strings"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

const channelAgentPubkeyHex = "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc"

func answeringChannelsWithTheirMembers(request *http.Request) (int, string) {
	switch path := request.URL.Path; {
	case strings.HasSuffix(path, "/requester.conversations.list"):
		return http.StatusOK, `{"conversations":[
			{"id":"channel-1","name":"전사-공지","kind":"group","participantExternalIDs":["` + requesterPubkeyHex + `","` + colleaguePubkeyHex + `","` + channelAgentPubkeyHex + `"]},
			{"id":"channel-3","name":"외부-행사","kind":"group","participantExternalIDs":["` + requesterPubkeyHex + `"]},
			{"id":"dm-1","name":"박예시","kind":"dm","participantExternalIDs":["` + requesterPubkeyHex + `","` + colleaguePubkeyHex + `"]}]}`
	case strings.HasSuffix(path, "/identity.self"):
		return http.StatusOK, `{"pubkeyHex":"` + channelAgentPubkeyHex + `","name":"김인턴"}`
	case strings.HasSuffix(path, "/requester.message.send"):
		return http.StatusOK, `{"id":"sent-1"}`
	case strings.HasSuffix(path, "/message.post"):
		return http.StatusOK, `{"messageID":"posted-1"}`
	}
	return answeringChannelsAsTheRequester(request)
}

func answeringPolicyAndAwaited(awaited capabilities.AwaitedCall) *standingIn {
	return answeringPerCall(func(request *http.Request) (int, string) {
		if request.URL.Path != capabilities.AwaitedCallPath {
			return http.StatusOK, memberPolicyFor("person-1", "member@example.com")
		}
		document, _ := json.Marshal(awaited)
		return http.StatusOK, string(document)
	})
}

func mentioningService(t *testing.T) (Service, *standingIn) {
	t.Helper()
	chatd := answeringPerCall(answeringChannelsWithTheirMembers)
	return mentioningServiceOver(t, chatd), chatd
}

func mentioningServiceOver(t *testing.T, chatd *standingIn) Service {
	t.Helper()
	return serviceReaching(t, map[gateBackend]*standingIn{
		chatdOverHTTP:    chatd,
		blueclawOverHTTP: answeringPolicyAndAwaited(capabilities.AwaitedCall{}),
		admindOverHTTP:   answeringPerCall(answeringTheDirectory),
	})
}

func calledByAnApp(toolName string, input string, permissions ...string) capabilities.ToolInvokeRequest {
	return capabilities.ToolInvokeRequest{
		ToolName: toolName,
		Input:    json.RawMessage(input),
		Actor:    capabilities.ActorContext{Scopes: permissions},
		Context:  capabilities.ToolInvokeContext{RequesterPersonID: "person-1", RequesterEmail: "member@example.com", OrderedBy: capabilities.OrderedByRequester},
	}
}

func calledByTheAgent(toolName string, input string) capabilities.ToolInvokeRequest {
	return inAChannel(channelToolCall(toolName, input))
}

func mentionsAskedOf(t *testing.T, chatd *standingIn, capability string) *messageMentions {
	t.Helper()
	asked := askedOf(chatd, capability)
	if len(asked) != 1 {
		t.Fatalf("expected one %s, chatd was asked %+v", capability, chatd.asked)
	}
	var body struct {
		Mentions *messageMentions `json:"mentions"`
	}
	if errorValue := json.Unmarshal([]byte(asked[0].Body), &body); errorValue != nil {
		t.Fatal(errorValue)
	}
	return body.Mentions
}

func textAskedOf(t *testing.T, chatd *standingIn, capability string) string {
	t.Helper()
	asked := askedOf(chatd, capability)
	if len(asked) != 1 {
		t.Fatalf("expected one %s, chatd was asked %+v", capability, chatd.asked)
	}
	var body struct {
		Message string `json:"message"`
		Body    string `json:"body"`
	}
	if errorValue := json.Unmarshal([]byte(asked[0].Body), &body); errorValue != nil {
		t.Fatal(errorValue)
	}
	return body.Message + body.Body
}

func TestAMessageCallsOnThePeopleItWrites(t *testing.T) {
	for name, attempt := range map[string]struct {
		request    capabilities.ToolInvokeRequest
		capability string
		expected   messageMentions
		written    string
	}{
		"a colleague and the agent, from the person": {
			calledByAnApp("message_send", `{"targetType":"channel","channelName":"전사-공지","sender":"requester","message":"<@박예시> <@agent> 확인 부탁해요"}`, capabilities.PublicPermissionWrite),
			"requester.message.send", messageMentions{ExternalIDs: []string{colleaguePubkeyHex, channelAgentPubkeyHex}}, "@박예시 @김인턴 확인 부탁해요",
		},
		"the agent by the name it goes by": {
			calledByAnApp("message_send", `{"targetType":"channel","channelID":"channel-1","sender":"requester","message":"<@김인턴> 정리해줘"}`, capabilities.PublicPermissionWrite),
			"requester.message.send", messageMentions{ExternalIDs: []string{channelAgentPubkeyHex}}, "@김인턴 정리해줘",
		},
		"everyone, from the agent": {
			calledByTheAgent("message_send", `{"targetType":"channel","channelName":"전사-공지","message":"<@everyone> 점검 안내"}`),
			"message.post", messageMentions{ExternalIDs: []string{}, IsEveryone: true}, "@all 점검 안내",
		},
		"a colleague, from the agent in the conversation it answers": {
			calledByTheAgent("message_send", `{"targetType":"currentChannel","message":"<@colleague@example.com> 확인 부탁드려요"}`),
			"message.post", messageMentions{ExternalIDs: []string{colleaguePubkeyHex}}, "@박예시 확인 부탁드려요",
		},
		"one person twice, by two names": {
			calledByTheAgent("message_send", `{"targetType":"currentChannel","message":"<@예시> 먼저, 그다음 <@박예시>"}`),
			"message.post", messageMentions{ExternalIDs: []string{colleaguePubkeyHex}}, "@박예시 먼저, 그다음 @박예시",
		},
	} {
		t.Run(name, func(t *testing.T) {
			service, chatd := mentioningService(t)

			response := sentThrough(t, service, attempt.request)

			if response.Status != "sent" {
				t.Fatalf("expected the message to be sent, got %+v", response)
			}
			if mentions := mentionsAskedOf(t, chatd, attempt.capability); mentions == nil || !reflect.DeepEqual(*mentions, attempt.expected) {
				t.Fatalf("expected %+v to be called on, got %+v", attempt.expected, mentions)
			}
			if written := textAskedOf(t, chatd, attempt.capability); written != attempt.written {
				t.Fatalf("the messenger draws a mention only where the shown name is written: expected %q, got %q", attempt.written, written)
			}
		})
	}
}

func TestAPostNamingItsChannelLandsWhereItsMentionsWereChecked(t *testing.T) {
	service, chatd := mentioningService(t)

	sentThrough(t, service, calledByTheAgent("message_send", `{"targetType":"channel","channelName":"#전사-공지","message":"<@박예시> 안내"}`))

	posted := askedOf(chatd, "message.post")
	if len(posted) != 1 || !strings.Contains(posted[0].Body, `"channelID":"channel-1"`) || strings.Contains(posted[0].Body, "channelName") {
		t.Fatalf("expected the post to name the resolved channel, chatd was asked %+v", posted)
	}
}

func TestAMentionThatWouldReachNobodySendsNothing(t *testing.T) {
	write := capabilities.PublicPermissionWrite
	for name, attempt := range map[string]struct {
		request   capabilities.ToolInvokeRequest
		errorCode string
	}{
		"someone who is not in the channel": {
			calledByAnApp("message_send", `{"targetType":"channel","channelName":"외부-행사","sender":"requester","message":"<@박예시>"}`, write), "mentioned_not_in_channel"},
		"a name nobody has": {
			calledByAnApp("message_send", `{"targetType":"channel","channelName":"전사-공지","sender":"requester","message":"<@최견본>"}`, write), "recipient_not_found"},
		"a name one letter off": {
			calledByAnApp("message_send", `{"targetType":"channel","channelName":"전사-공지","sender":"requester","message":"<@박예지>"}`, write), "interaction_required"},
		"a direct message": {
			calledByAnApp("message_send", `{"targetType":"directMessage","personHint":"박예시","message":"<@박예시>"}`, write), "invalid_input"},
		"the agent from the agent's own post": {
			calledByAnApp("message_send", `{"targetType":"channel","channelName":"전사-공지","message":"<@agent>"}`, write), "agent_calls_itself"},
		"the agent by the agent in the requester's name": {
			calledByTheAgent("message_send", `{"targetType":"currentChannel","sender":"requester","message":"<@agent> 계속해"}`), "agent_calls_itself"},
		"the agent by its name, by the agent": {
			calledByTheAgent("message_send", `{"targetType":"currentChannel","sender":"requester","message":"<@김인턴> 계속해"}`), "agent_calls_itself"},
	} {
		t.Run(name, func(t *testing.T) {
			service, chatd := mentioningService(t)

			response := sentThrough(t, service, attempt.request)

			if response.ErrorCode != attempt.errorCode {
				t.Fatalf("expected %s, got %+v", attempt.errorCode, response)
			}
			if len(askedOf(chatd, "message.post"))+len(askedOf(chatd, "requester.message.send")) != 0 {
				t.Fatalf("something was sent: %+v", chatd.asked)
			}
		})
	}
}

func TestAnEditKeepsWhomTheMessageCallsOnAndAddsWhomItWrites(t *testing.T) {
	alreadyCalled := strings.Repeat("d", 64)
	for input, expected := range map[string]struct {
		mentions *messageMentions
		written  string
	}{
		`{"messageID":"post-1","text":"9월 2일로 옮깁니다"}`: {nil, "9월 2일로 옮깁니다"},
		`{"messageID":"post-1","text":"<@예시> 9월 2일로 옮깁니다"}`: {
			&messageMentions{ExternalIDs: []string{alreadyCalled, colleaguePubkeyHex}}, "@박예시 9월 2일로 옮깁니다"},
		`{"messageID":"post-1","oldText":"9월 1일로","newText":"<@everyone> 9월 2일로"}`: {
			&messageMentions{ExternalIDs: []string{alreadyCalled}, IsEveryone: true}, "@all 9월 2일로 옮깁니다"},
	} {
		chatd := answeringPerCall(func(request *http.Request) (int, string) {
			if strings.HasSuffix(request.URL.Path, "/message.search") {
				return http.StatusOK, `{"channelID":"channel-1","candidates":[{"messageID":"post-1","channelID":"channel-1","text":"9월 1일로 옮깁니다","editable":true,"mentions":{"externalIDs":["` + alreadyCalled + `"],"isEveryone":false}}]}`
			}
			return answeringChannelsWithTheirMembers(request)
		})
		service := mentioningServiceOver(t, chatd)

		response := sentThrough(t, service, calledByAnApp("message_update", input, capabilities.PublicPermissionWrite))

		if response.Status != "updated" {
			t.Fatalf("%s answered %+v", input, response)
		}
		if mentions := mentionsAskedOf(t, chatd, "message.edit"); !reflect.DeepEqual(mentions, expected.mentions) {
			t.Fatalf("%s asked chatd to mention %+v, expected %+v", input, mentions, expected.mentions)
		}
		if written := textAskedOf(t, chatd, "message.edit"); written != expected.written {
			t.Fatalf("%s wrote %q, expected %q", input, written, expected.written)
		}
	}
}

func TestAnApprovalReadsTheMessageWithItsMentionsResolved(t *testing.T) {
	service, _ := mentioningService(t)

	target := decodeResolvedApprovalTarget(t, resolveApprovalTargetThroughRoute(t, service, "message_send",
		json.RawMessage(`{"targetType":"channel","channelName":"전사-공지","message":"<@예시> 님, 공유드립니다"}`)))

	if target.ID != "channel-1" || target.Title != "#전사-공지, mentioning @박예시" || target.Preview != "@박예시 님, 공유드립니다" {
		t.Fatalf("the approver reads whom the message calls on and the text as it will be posted, got %+v", target)
	}
}

func TestAMentionThatWouldReachNobodyIsRefusedBeforeAnybodyIsAskedToApproveIt(t *testing.T) {
	for input, errorCode := range map[string]string{
		`{"targetType":"channel","channelName":"외부-행사","message":"<@박예시>"}`:    "mentioned_not_in_channel",
		`{"targetType":"channel","channelName":"전사-공지","message":"<@최견본>"}`:    "recipient_not_found",
		`{"targetType":"channel","channelName":"전사-공지","message":"<@박예지>"}`:    "interaction_required",
		`{"targetType":"directMessage","personHint":"박예시","message":"<@박예시>"}`: "invalid_input",
	} {
		service, _ := mentioningService(t)

		response := resolveApprovalTargetThroughRoute(t, service, "message_send", json.RawMessage(input))

		if response.ErrorCode != errorCode {
			t.Fatalf("%s: expected %s before the approval, got %+v", input, errorCode, response)
		}
	}
}

func TestEveryoneIsWrittenTheWayTheMessengerScreenDrawsIt(t *testing.T) {
	screen, errorValue := os.ReadFile("../../web/src/lib/messenger/mention-candidates.ts")
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	if !strings.Contains(string(screen), "export const everyoneLabel = '"+everyoneMentionName+"';") {
		t.Fatalf("the screen no longer draws everyone as @%s", everyoneMentionName)
	}
}

func TestASendIDIsTheRequestersOwnAndReachesEveryWayASendGoesOut(t *testing.T) {
	sendIDOf := func(request capabilities.ToolInvokeRequest, capability string) string {
		service, chatd := mentioningService(t)
		if response := sentThrough(t, service, request); response.Status != "sent" {
			t.Fatalf("expected the message to be sent, got %+v", response)
		}
		var body struct {
			SendID string `json:"sendID"`
		}
		_ = json.Unmarshal([]byte(askedOf(chatd, capability)[0].Body), &body)
		return body.SendID
	}
	asTheRequester := `{"targetType":"channel","channelName":"전사-공지","sender":"requester","message":"네","sendID":"retry-1"}`
	asTheAgent := `{"targetType":"channel","channelName":"전사-공지","message":"네","sendID":"retry-1"}`
	colleaguesCall := calledByAnApp("message_send", asTheAgent, capabilities.PublicPermissionWrite)
	colleaguesCall.Context.RequesterPersonID, colleaguesCall.Context.RequesterEmail = "person-2", "colleague@example.com"

	first := sendIDOf(calledByAnApp("message_send", asTheRequester, capabilities.PublicPermissionWrite), "requester.message.send")
	posted := sendIDOf(calledByAnApp("message_send", asTheAgent, capabilities.PublicPermissionWrite), "message.post")
	colleagues := sendIDOf(colleaguesCall, "message.post")

	if first == "" || posted != first {
		t.Fatalf("one person's ID reached chatd as %q and %q", first, posted)
	}
	if colleagues == posted {
		t.Fatal("two people who chose one ID would answer each other's message")
	}
}

func TestADirectMessageCarriesItsSendIDToTheOneThatSignsIt(t *testing.T) {
	standIn := &threadStandIn{}
	service := threadStandInService(t, standIn)

	response := sentByAnApp(t, service, capabilities.PublicPermissionWrite, `{"targetType":"directMessage","message":"보고서 정리해줘","sendID":"retry-1"}`)

	if response.Status != "sent" || len(standIn.sentAsked) != 1 || standIn.sentAsked[0].SendID == "" {
		t.Fatalf("expected the send ID to reach admind, got %+v %+v", response, standIn.sentAsked)
	}
}
