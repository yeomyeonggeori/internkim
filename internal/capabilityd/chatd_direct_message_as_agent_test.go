package capabilityd

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

const openedDirectMessage = "buzz:dm-uuid"

func answerWithAnOpenedDirectMessage(writer http.ResponseWriter, request *http.Request) bool {
	if !strings.HasSuffix(request.URL.Path, "/dm.open") {
		return false
	}
	_ = json.NewEncoder(writer).Encode(map[string]string{"conversationID": openedDirectMessage, "replyTargetID": openedDirectMessage})
	return true
}

func TestTheAgentWritesToAPersonUnderItsOwnNameWhenAsked(t *testing.T) {
	standIn := &directMessageStandIn{}
	service := directMessageStandInService(t, standIn)

	response := sendDirectMessage(t, service, `{"targetType":"directMessage","personHint":"이샘플","message":"회의가 3시로 바뀌었습니다","sender":"agent"}`, askedByAMember)

	if response.Status != "sent" || len(standIn.sentThroughTheDirectory) != 0 || len(standIn.postedByTheAgent) != 1 {
		t.Fatalf("expected one message under the agent's name, got %+v agent %+v requester %+v", response, standIn.postedByTheAgent, standIn.sentThroughTheDirectory)
	}
	if posted := standIn.postedByTheAgent[0]; posted.ThreadID != openedDirectMessage || posted.Message != "회의가 3시로 바뀌었습니다" {
		t.Fatalf("the agent posted %+v, expected the message in its direct conversation with the person", posted)
	}
}

func TestADirectMessageStaysTheRequestersUnlessTheAgentIsNamed(t *testing.T) {
	for _, sender := range []string{"", `,"sender":"requester"`} {
		standIn := &directMessageStandIn{}
		service := directMessageStandInService(t, standIn)

		response := sendDirectMessage(t, service, `{"targetType":"directMessage","personHint":"이샘플","message":"안녕하세요"`+sender+`}`, askedByAMember)

		if response.Status != "sent" || len(standIn.sentThroughTheDirectory) != 1 || len(standIn.chatdAsked) != 0 {
			t.Fatalf("sender %q: expected the requester's own message, got %+v, chatd was asked %v", sender, response, standIn.chatdAsked)
		}
	}
}

func TestTheAgentWritesToSeveralPeopleWithFilesItKeeps(t *testing.T) {
	standIn := &directMessageStandIn{}
	service := directMessageStandInService(t, standIn)

	response := sendDirectMessage(t, service, `{"targetType":"directMessage","personHints":["이샘플","박예시"],"message":"공유합니다","attachments":["/workspace/plan.png"],"sender":"agent"}`, askedByAMember)

	if response.Status != "sent" || len(standIn.postedByTheAgent) != 2 {
		t.Fatalf("expected a message to each person, got %+v %+v", response, standIn.postedByTheAgent)
	}
	for _, posted := range standIn.postedByTheAgent {
		if len(posted.Attachments) != 1 || posted.Attachments[0].Filename != "plan.png" {
			t.Fatalf("a recipient got the message without the file: %+v", posted)
		}
	}
	if len(standIn.filesAsked) != 1 || standIn.filesAsked[0].requester != "asker@example.com" || standIn.filesAsked[0].sentAs != "" {
		t.Fatalf("the file is read once as the person who asked and kept under the agent's key, asked %+v", standIn.filesAsked)
	}
}

func TestABlockHoldsWhenTheAgentWritesForTheRequester(t *testing.T) {
	standIn := &directMessageStandIn{blockedRecipientEmail: "sample@example.com"}
	service := directMessageStandInService(t, standIn)

	response := sendDirectMessage(t, service, `{"targetType":"directMessage","personHint":"이샘플","message":"안녕하세요","sender":"agent"}`, askedByAMember)

	if response.ErrorCode != "recipient_blocked" || len(standIn.chatdAsked) != 0 {
		t.Fatalf("expected the block to stop the message, got %+v, chatd was asked %v", response, standIn.chatdAsked)
	}
}

func TestAMessageToTheAgentIsNeverSentUnderTheAgentsName(t *testing.T) {
	standIn := &directMessageStandIn{}
	service := directMessageStandInService(t, standIn)

	response := sendDirectMessage(t, service, `{"targetType":"directMessage","message":"정리해 주세요","sender":"agent"}`, askedByAMember)

	if response.ErrorCode != "unsupported_target" || len(standIn.chatdAsked) != 0 || len(standIn.sentThroughTheDirectory) != 0 {
		t.Fatalf("expected the message to nobody refused, got %+v", response)
	}
}

func TestTheAgentAnswersInTheThreadOfItsDirectConversation(t *testing.T) {
	thread := messageThread{ChannelID: "dm-uuid", RootMessageID: "root-1"}
	elsewhere := messageThread{ChannelID: "another-room", RootMessageID: "root-1"}
	for named, expectedThreadID := range map[messageThread]string{thread: "buzz:dm-uuid:root-1", elsewhere: ""} {
		service := directMessageStandInService(t, &directMessageStandIn{})

		threadID, failure, hasFailure := service.agentDirectMessageThread(t.Context(), askedByAMember,
			directoryPerson{Email: "sample@example.com"}, platformMessageSendInput{ReplyToMessageID: "message-1", Thread: named})

		if threadID != expectedThreadID || hasFailure != (expectedThreadID == "") {
			t.Fatalf("%+v answered %q %+v, expected %q", named, threadID, failure, expectedThreadID)
		}
		if hasFailure && failure.ErrorCode != "thread_elsewhere" {
			t.Fatalf("a thread in another conversation answered %+v", failure)
		}
	}
}

func chatdRecordingAgentPosts(t *testing.T, standIn *directMessageStandIn) *httptest.Server {
	t.Helper()
	chatd := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		standIn.chatdAsked = append(standIn.chatdAsked, request.URL.Path)
		if answerWithAnOpenedDirectMessage(writer, request) {
			return
		}
		var posted chatdMessagePostRequest
		_ = json.NewDecoder(request.Body).Decode(&posted)
		standIn.postedByTheAgent = append(standIn.postedByTheAgent, posted)
		_ = json.NewEncoder(writer).Encode(chatdMessagePostResponse{MessageID: "event-as-agent"})
	}))
	t.Cleanup(chatd.Close)
	return chatd
}

var toldByTheCompany = capabilities.ToolInvokeContext{RequesterEmail: "sample@example.com", OrderedBy: capabilities.OrderedByCompany}
