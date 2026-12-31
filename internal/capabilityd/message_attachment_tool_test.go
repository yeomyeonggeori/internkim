package capabilityd

import (
	"context"
	"net/http"
	"strings"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

const messageWithTwoFiles = `{"id":"post-1","conversationID":"channel-1","attachments":[
	{"id":"http://media.test/media/1.pdf","filename":"견적서.pdf","contentType":"application/pdf","sizeBytes":10},
	{"id":"http://media.test/media/2.png","filename":"배치도.png","contentType":"image/png","sizeBytes":20}]}`

func TestTheFilesOfAMessageAreOpenedAsThePersonWhoAsks(t *testing.T) {
	for input, expectedPaths := range map[string][]string{
		`{"messageID":"post-1"}`:                      {"1.pdf", "2.png"},
		`{"messageID":"post-1","fileName":"배치도.png"}`: {"2.png"},
	} {
		service, _, _ := askedInTheMessenger(t, messageWithTwoFiles, capabilities.AwaitedCall{})
		relay := answering(`{"file":{"address":"http://store.test/signed","sizeBytes":20}}`)
		service.Configuration.RelayBaseURL = servedOnLoopback(t, relay.handler(t))

		response, errorValue := service.invokeMessageAttachmentDownloadTool(context.Background(), calledByAnApp(messageAttachmentDownloadToolName, input, capabilities.PublicPermissionRead))

		if errorValue != nil || response.IsError || strings.Count(string(response.Result), `"downloadURL":"http://store.test/signed"`) != len(expectedPaths) || !strings.Contains(string(response.Result), `"fileName":"배치도.png"`) {
			t.Fatalf("%s answered %+v %v", input, response, errorValue)
		}
		for position, asked := range relay.asked {
			if asked.Path != relayFileAttachmentPath || !strings.Contains(asked.Body, `"requester":"member@example.com"`) || !strings.Contains(asked.Body, expectedPaths[position]) {
				t.Fatalf("%s asked the relay %+v", input, relay.asked)
			}
		}
	}
}

func TestAFileTheMessengerDoesNotShowThePersonIsNotAnswered(t *testing.T) {
	service, _, _ := askedInTheMessenger(t, messageWithTwoFiles, capabilities.AwaitedCall{})
	relay := answeringPerCall(func(*http.Request) (int, string) {
		return http.StatusNotFound, `{"error":"not yours","kind":"not_found"}`
	})
	service.Configuration.RelayBaseURL = servedOnLoopback(t, relay.handler(t))

	response, _ := service.invokeMessageAttachmentDownloadTool(context.Background(), calledByAnApp(messageAttachmentDownloadToolName, `{"messageID":"post-1"}`, capabilities.PublicPermissionRead))

	if response.ErrorCode != "not_found" || strings.Contains(string(response.Result), "downloadURL") {
		t.Fatalf("expected the messenger's refusal, got %+v", response)
	}
}

func TestAFileTheMessageDoesNotCarryIsAnsweredWithTheOnesItDoes(t *testing.T) {
	service, _, _ := askedInTheMessenger(t, messageWithTwoFiles, capabilities.AwaitedCall{})

	response, _ := service.invokeMessageAttachmentDownloadTool(context.Background(), calledByAnApp(messageAttachmentDownloadToolName, `{"messageID":"post-1","fileName":"계약서.pdf"}`, capabilities.PublicPermissionRead))

	if response.ErrorCode != "attachment_not_found" || !strings.Contains(response.Message, "견적서.pdf, 배치도.png") {
		t.Fatalf("expected the files the message carries, got %+v", response)
	}
}
