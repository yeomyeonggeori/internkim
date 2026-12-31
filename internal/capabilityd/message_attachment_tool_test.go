package capabilityd

import (
	"context"
	"io"
	"net/http"
	"slices"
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
		relay := answering(`{"transfer":{"state":"ready","address":"http://store.test/signed","sizeBytes":20}}`)
		service.Configuration.RelayBaseURL = servedOnLoopback(t, relay.handler(t))

		response, errorValue := service.invokeMessageAttachmentDownloadTool(context.Background(), calledByAnApp(messageAttachmentDownloadToolName, input, capabilities.PublicPermissionRead))

		if errorValue != nil || response.IsError || strings.Count(string(response.Result), `"downloadURL":"http://store.test/signed"`) != len(expectedPaths) || !strings.Contains(string(response.Result), `"fileName":"배치도.png"`) {
			t.Fatalf("%s answered %+v %v", input, response, errorValue)
		}
		for _, expectedPath := range expectedPaths {
			isAskedFor := slices.ContainsFunc(relay.asked, func(asked askedOfBackend) bool {
				return asked.Path == relayFileAttachmentPath && strings.Contains(asked.Body, `"requester":"member@example.com"`) && strings.Contains(asked.Body, expectedPath)
			})
			if !isAskedFor || len(relay.asked) != len(expectedPaths) {
				t.Fatalf("%s asked the relay %+v", input, relay.asked)
			}
		}
	}
}

func TestAFileThatNeedsLongerIsAnsweredBesideTheOnesThatAreReady(t *testing.T) {
	service, _, _ := askedInTheMessenger(t, messageWithTwoFiles, capabilities.AwaitedCall{})
	relay := answeringPerCall(func(request *http.Request) (int, string) {
		asked, _ := io.ReadAll(request.Body)
		if strings.Contains(string(asked), "1.pdf") {
			return http.StatusOK, `{"transfer":{"state":"pending","copiedBytes":4,"totalBytes":10}}`
		}
		return http.StatusOK, `{"transfer":{"state":"ready","address":"http://store.test/signed","sizeBytes":20}}`
	})
	service.Configuration.RelayBaseURL = servedOnLoopback(t, relay.handler(t))

	response, _ := service.invokeMessageAttachmentDownloadTool(context.Background(), calledByAnApp(messageAttachmentDownloadToolName, `{"messageID":"post-1"}`, capabilities.PublicPermissionRead))

	expected := `"attachments":[{"fileName":"견적서.pdf","isReady":false,"sizeBytes":10,"copiedBytes":4,"contentType":"application/pdf"},{"fileName":"배치도.png","isReady":true,"downloadURL":"http://store.test/signed","sizeBytes":20,"contentType":"image/png"}]`
	if response.IsError || !strings.Contains(string(response.Result), expected) {
		t.Fatalf("answered %+v", response)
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
