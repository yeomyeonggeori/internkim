package capabilityd

import (
	"encoding/json"
	"net/http"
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
	return serviceReaching(t, map[gateBackend]*standingIn{
		chatdOverHTTP:    chatd,
		blueclawOverHTTP: answeringPolicyAndAwaited(capabilities.AwaitedCall{}),
		admindOverHTTP:   answeringPerCall(answeringTheDirectory),
	}), chatd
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

func TestAMessageCallsOnThePeopleItsHintsName(t *testing.T) {
	for name, attempt := range map[string]struct {
		request    capabilities.ToolInvokeRequest
		capability string
		expected   messageMentions
	}{
		"a colleague and the agent, from the person": {
			calledByAnApp("message_send", `{"targetType":"channel","channelName":"전사-공지","sender":"requester","message":"@박예시 @김인턴 확인 부탁해요","mentionHints":["박예시","agent"]}`, capabilities.PublicPermissionWrite),
			"requester.message.send", messageMentions{ExternalIDs: []string{colleaguePubkeyHex, channelAgentPubkeyHex}},
		},
		"the agent by the name it goes by": {
			calledByAnApp("message_send", `{"targetType":"channel","channelID":"channel-1","sender":"requester","message":"@김인턴 정리해줘","mentionHints":["김인턴"]}`, capabilities.PublicPermissionWrite),
			"requester.message.send", messageMentions{ExternalIDs: []string{channelAgentPubkeyHex}},
		},
		"everyone, from the agent": {
			calledByTheAgent("message_send", `{"targetType":"channel","channelName":"전사-공지","message":"점검 안내","isEveryoneMentioned":true}`),
			"message.post", messageMentions{ExternalIDs: []string{}, IsEveryone: true},
		},
		"a colleague, from the agent in the conversation it answers": {
			calledByTheAgent("message_send", `{"targetType":"currentChannel","message":"@박예시 확인 부탁드려요","mentionHints":["colleague@example.com"]}`),
			"message.post", messageMentions{ExternalIDs: []string{colleaguePubkeyHex}},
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
		})
	}
}

func TestAPostNamingItsChannelLandsWhereItsMentionsWereChecked(t *testing.T) {
	service, chatd := mentioningService(t)

	sentThrough(t, service, calledByTheAgent("message_send", `{"targetType":"channel","channelName":"#전사-공지","message":"안내","mentionHints":["박예시"]}`))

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
			calledByAnApp("message_send", `{"targetType":"channel","channelName":"외부-행사","sender":"requester","message":"@박예시","mentionHints":["박예시"]}`, write), "mentioned_not_in_channel"},
		"a name nobody has": {
			calledByAnApp("message_send", `{"targetType":"channel","channelName":"전사-공지","sender":"requester","message":"@최견본","mentionHints":["최견본"]}`, write), "recipient_not_found"},
		"a name one letter off": {
			calledByAnApp("message_send", `{"targetType":"channel","channelName":"전사-공지","sender":"requester","message":"@박예지","mentionHints":["박예지"]}`, write), "interaction_required"},
		"a direct message": {
			calledByAnApp("message_send", `{"targetType":"directMessage","personHint":"박예시","message":"@박예시","mentionHints":["박예시"]}`, write), "invalid_input"},
		"the agent from the agent's own post": {
			calledByAnApp("message_send", `{"targetType":"channel","channelName":"전사-공지","message":"@김인턴","mentionHints":["agent"]}`, write), "agent_calls_itself"},
		"the agent by the agent in the requester's name": {
			calledByTheAgent("message_send", `{"targetType":"currentChannel","sender":"requester","message":"@김인턴 계속해","mentionHints":["agent"]}`), "agent_calls_itself"},
		"the agent by its name, by the agent": {
			calledByTheAgent("message_send", `{"targetType":"currentChannel","sender":"requester","message":"@김인턴 계속해","mentionHints":["김인턴"]}`), "agent_calls_itself"},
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

func TestAnEditKeepsWhomTheMessageCallsOnUnlessItNamesThem(t *testing.T) {
	for input, expected := range map[string]*messageMentions{
		`{"messageID":"post-1","text":"9월 2일로 옮깁니다"}`:                             nil,
		`{"messageID":"post-1","text":"@박예시 9월 2일로 옮깁니다","mentionHints":["박예시"]}`: {ExternalIDs: []string{colleaguePubkeyHex}},
		`{"messageID":"post-1","isEveryoneMentioned":true}`:                       {ExternalIDs: []string{}, IsEveryone: true},
		`{"messageID":"post-1","text":"9월 2일로 옮깁니다","mentionHints":[]}`:           {ExternalIDs: []string{}},
	} {
		service, chatd := mentioningService(t)

		response := sentThrough(t, service, calledByAnApp("message_update", input, capabilities.PublicPermissionWrite))

		if response.Status != "updated" {
			t.Fatalf("%s answered %+v", input, response)
		}
		if mentions := mentionsAskedOf(t, chatd, "message.edit"); !reflect.DeepEqual(mentions, expected) {
			t.Fatalf("%s asked chatd to mention %+v, expected %+v", input, mentions, expected)
		}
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
