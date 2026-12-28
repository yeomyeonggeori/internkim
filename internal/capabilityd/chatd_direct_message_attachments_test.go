package capabilityd

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

type directMessageStandIn struct {
	sentThroughTheDirectory []directoryDirectMessageRequest
	filesAsked              []fileAskedOfTheRelay
	chatdAsked              []string
	postedByTheAgent        []chatdMessagePostRequest
	blockedRecipientEmail   string
}

func directMessageStandInService(t *testing.T, standIn *directMessageStandIn) Service {
	t.Helper()
	admind := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		switch request.URL.Path {
		case "/admin/api/directory/people":
			json.NewEncoder(writer).Encode(map[string]any{"people": []map[string]any{
				{"memberID": "m-1", "email": "sample@example.com", "name": "이샘플"},
				{"memberID": "m-2", "email": "example@example.com", "name": "박예시"},
			}})
		case "/admin/api/directory/buzz-key":
			var asked directoryBuzzKeyRequest
			json.NewDecoder(request.Body).Decode(&asked)
			if asked.WritingFrom != "" && asked.Email == standIn.blockedRecipientEmail {
				writer.WriteHeader(http.StatusForbidden)
				json.NewEncoder(writer).Encode(map[string]string{"error": "blocked", "reason": blockedDirectMessageReason})
				return
			}
			json.NewEncoder(writer).Encode(map[string]string{"pubkeyHex": "4444444444444444444444444444444444444444444444444444444444444444"})
		case "/admin/api/directory/direct-message":
			var sent directoryDirectMessageRequest
			json.NewDecoder(request.Body).Decode(&sent)
			standIn.sentThroughTheDirectory = append(standIn.sentThroughTheDirectory, sent)
			json.NewEncoder(writer).Encode(map[string]string{"channelID": "dm-" + sent.RecipientEmail, "messageID": "event-" + sent.RecipientEmail})
		default:
			http.NotFound(writer, request)
		}
	}))
	t.Cleanup(admind.Close)
	chatd := chatdRecordingAgentPosts(t, standIn)
	return Service{Configuration: Configuration{
		ChatdEndpoint: chatd.URL,
		ChatdPlatform: "buzz",
		AdmindBaseURL: admind.URL,
		RelayBaseURL:  aRelayHandingOverFiles(t, &standIn.filesAsked),
	}}
}

func sendDirectMessage(t *testing.T, service Service, input string, toolContext capabilities.ToolInvokeContext) capabilities.ToolInvokeResponse {
	t.Helper()
	response, errorValue := service.invokePlatformMessageSend(context.Background(), capabilities.ToolInvokeRequest{
		ToolName: "message_send",
		Input:    json.RawMessage(input),
		Context:  toolContext,
	})
	if errorValue != nil {
		t.Fatalf("message_send failed outright: %v", errorValue)
	}
	return response
}

var askedByAMember = capabilities.ToolInvokeContext{RequesterEmail: "asker@example.com", OrderedBy: capabilities.OrderedByRequester}

func keptUnderTheRequestersKey(t *testing.T, asked []fileAskedOfTheRelay) {
	t.Helper()
	for _, file := range asked {
		if file.sentAs != "requester" {
			t.Fatalf("a file sent under the requester's name was kept under another key: %+v", asked)
		}
	}
}

func carriesTheFile(sent directoryDirectMessageRequest, filename string) bool {
	return len(sent.Attachments) == 1 && sent.Attachments[0].Filename == filename && sent.Attachments[0].Digest == "digest-of-"+filename
}

func TestADirectMessageToAPersonCarriesTheFilesUnderTheRequestersName(t *testing.T) {
	standIn := &directMessageStandIn{}
	service := directMessageStandInService(t, standIn)

	response := sendDirectMessage(t, service, `{"targetType":"directMessage","personHint":"이샘플","message":"","attachments":["/workspace/photo.png"]}`, askedByAMember)

	if response.Outcome == capabilities.ToolOutcomeFailed || len(standIn.sentThroughTheDirectory) != 1 {
		t.Fatalf("expected one message under the requester's name, got %+v %+v", response, standIn.sentThroughTheDirectory)
	}
	sent := standIn.sentThroughTheDirectory[0]
	if sent.SenderEmail != "asker@example.com" || sent.RecipientEmail != "sample@example.com" || !carriesTheFile(sent, "photo.png") {
		t.Fatalf("the file did not go to the person under the requester's name: %+v", sent)
	}
	if len(standIn.chatdAsked) != 0 {
		t.Fatalf("the agent signed for somebody else at %v", standIn.chatdAsked)
	}
	keptUnderTheRequestersKey(t, standIn.filesAsked)
}

func TestAMessageToTheAgentCarriesTheFilesTheRequesterShared(t *testing.T) {
	standIn := &directMessageStandIn{}
	service := directMessageStandInService(t, standIn)

	response := sendDirectMessage(t, service, `{"targetType":"directMessage","message":"정리해 주세요","attachments":["/workspace/minutes.png"]}`, askedByAMember)

	if response.Outcome == capabilities.ToolOutcomeFailed || len(standIn.sentThroughTheDirectory) != 1 {
		t.Fatalf("expected one message to the agent, got %+v %+v", response, standIn.sentThroughTheDirectory)
	}
	sent := standIn.sentThroughTheDirectory[0]
	if sent.RecipientEmail != "" || sent.Message != "정리해 주세요" || !carriesTheFile(sent, "minutes.png") {
		t.Fatalf("the file did not reach the agent with the message: %+v", sent)
	}
	keptUnderTheRequestersKey(t, standIn.filesAsked)
}

func TestABroadcastReadsEachFileOnceAndHandsItToEveryRecipient(t *testing.T) {
	standIn := &directMessageStandIn{}
	service := directMessageStandInService(t, standIn)

	response := sendDirectMessage(t, service, `{"targetType":"directMessage","personHints":["이샘플","박예시"],"message":"공유합니다","attachments":["/workspace/plan.png"]}`, askedByAMember)

	if response.Outcome == capabilities.ToolOutcomeFailed || len(standIn.sentThroughTheDirectory) != 2 {
		t.Fatalf("expected a message to each person, got %+v %+v", response, standIn.sentThroughTheDirectory)
	}
	for _, sent := range standIn.sentThroughTheDirectory {
		if !carriesTheFile(sent, "plan.png") {
			t.Fatalf("a recipient got the message without the file: %+v", sent)
		}
	}
	if len(standIn.filesAsked) != 1 {
		t.Fatalf("expected the file read once for the whole broadcast, read %+v", standIn.filesAsked)
	}
	keptUnderTheRequestersKey(t, standIn.filesAsked)
}

func TestADirectMessageWhoseFileCannotBeReadSendsNothing(t *testing.T) {
	standIn := &directMessageStandIn{}
	service := directMessageStandInService(t, standIn)

	response := sendDirectMessage(t, service, `{"targetType":"directMessage","personHints":["이샘플","박예시"],"message":"공유합니다","attachments":["/workspace/private/people/colleague/급여.xlsx"]}`, askedByAMember)

	if response.ErrorCode != "not_allowed" || len(standIn.sentThroughTheDirectory) != 0 || len(standIn.chatdAsked) != 0 {
		t.Fatalf("expected the unreadable file to stop every send, got %+v %+v", response, standIn.sentThroughTheDirectory)
	}
}

func TestATellingCarriesItsFilesUnderTheAgentsName(t *testing.T) {
	standIn := &directMessageStandIn{}
	service := directMessageStandInService(t, standIn)

	response := sendDirectMessage(t, service, `{"targetType":"directMessage","personHint":"이샘플","message":"결재 문서입니다","attachments":["/workspace/approval.png"]}`, toldByTheCompany)

	if response.Status != "sent" || len(standIn.sentThroughTheDirectory) != 0 || len(standIn.postedByTheAgent) != 1 {
		t.Fatalf("expected the telling under the agent's name, got %+v agent %+v", response, standIn.postedByTheAgent)
	}
	if posted := standIn.postedByTheAgent[0]; len(posted.Attachments) != 1 || posted.Attachments[0].Filename != "approval.png" {
		t.Fatalf("the telling went out without its file: %+v", posted)
	}
}

func TestAMessageMayBeOnlyFilesButNeverEmpty(t *testing.T) {
	if _, errorValue := decodePlatformMessageSendInput(json.RawMessage(`{"targetType":"currentThread","message":"","attachments":["/workspace/photo.png"]}`)); errorValue != nil {
		t.Fatalf("a photo sent alone was refused: %v", errorValue)
	}
	if _, errorValue := decodePlatformMessageSendInput(json.RawMessage(`{"targetType":"currentThread","message":"  "}`)); errorValue == nil {
		t.Fatal("a message with neither text nor files was accepted")
	}
}
