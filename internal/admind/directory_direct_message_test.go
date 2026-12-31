package admind

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path"
	"testing"

	nostr "github.com/nbd-wtf/go-nostr"

	"github.com/yeomyeonggeori/internkim/internal/buzzidentity"
)

func sentThroughChatd(t *testing.T, payload map[string]string) map[string]string {
	t.Helper()
	var sent map[string]string
	chatd := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		json.NewDecoder(request.Body).Decode(&sent)
		json.NewEncoder(writer).Encode(directoryDirectMessageResponse{ChannelID: "dm-uuid", MessageID: "event-1"})
	}))
	defer chatd.Close()
	service := buzzKeyTestService(t, "sample@example.com")
	directory := service.HTTPClient
	service.HTTPClient = &http.Client{Transport: roundTripFunc(func(request *http.Request) (*http.Response, error) {
		if request.URL.Host == chatd.Listener.Addr().String() {
			return http.DefaultTransport.RoundTrip(request)
		}
		return directory.Transport.RoundTrip(request)
	})}
	service.Configuration.ChatdEndpoint = chatd.URL
	service.Configuration.ChatdPlatform = "buzz"
	body, _ := json.Marshal(payload)
	recorder := httptest.NewRecorder()
	service.handleDirectoryDirectMessage(recorder, httptest.NewRequest(http.MethodPost, "/admin/api/directory/direct-message", bytes.NewReader(body)))
	if recorder.Code != http.StatusOK {
		t.Fatalf("answered %d: %s", recorder.Code, recorder.Body.String())
	}
	return sent
}

func TestAMemberNamingNobodyWritesToTheAgentUnderTheirOwnKey(t *testing.T) {
	sent := sentThroughChatd(t, map[string]string{"senderEmail": "sample@example.com", "message": "안녕하세요"})

	if sent["userSecretHex"] != buzzidentity.Secret("test-seed", "sample@example.com") {
		t.Fatalf("the message was not signed as the member: %+v", sent)
	}
	if _, namesACounterpart := sent["counterpartPubkeyHex"]; namesACounterpart {
		t.Fatalf("chatd addresses the agent when nobody is named, and was handed %+v", sent)
	}
}

func TestAMemberNamingAColleagueWritesToThatColleague(t *testing.T) {
	sent := sentThroughChatd(t, map[string]string{"senderEmail": "sample@example.com", "recipientEmail": "sample@example.com", "message": "안녕하세요"})

	expectedPubkey, _ := nostr.GetPublicKey(buzzidentity.Secret("test-seed", "sample@example.com"))
	if sent["counterpartPubkeyHex"] != expectedPubkey {
		t.Fatalf("the colleague was not addressed: %+v", sent)
	}
}

type askedOfChatd struct {
	capability string
	body       map[string]any
}

func directMessageThroughChatd(t *testing.T, payload map[string]any) ([]askedOfChatd, directoryDirectMessageResponse) {
	t.Helper()
	var asked []askedOfChatd
	chatd := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		var body map[string]any
		json.NewDecoder(request.Body).Decode(&body)
		capability := path.Base(request.URL.Path)
		asked = append(asked, askedOfChatd{capability: capability, body: body})
		switch capability {
		case "dm.ensure":
			json.NewEncoder(writer).Encode(map[string]string{"channelID": "dm-with-files"})
		case "person.message.send":
			json.NewEncoder(writer).Encode(map[string]string{"id": "event-with-files"})
		default:
			json.NewEncoder(writer).Encode(directoryDirectMessageResponse{ChannelID: "dm-uuid", MessageID: "event-1"})
		}
	}))
	defer chatd.Close()
	service := buzzKeyTestService(t, "sample@example.com")
	directory := service.HTTPClient
	service.HTTPClient = &http.Client{Transport: roundTripFunc(func(request *http.Request) (*http.Response, error) {
		if request.URL.Host == chatd.Listener.Addr().String() {
			return http.DefaultTransport.RoundTrip(request)
		}
		return directory.Transport.RoundTrip(request)
	})}
	service.Configuration.ChatdEndpoint = chatd.URL
	service.Configuration.ChatdPlatform = "buzz"
	body, _ := json.Marshal(payload)
	recorder := httptest.NewRecorder()
	service.handleDirectoryDirectMessage(recorder, httptest.NewRequest(http.MethodPost, "/admin/api/directory/direct-message", bytes.NewReader(body)))
	if recorder.Code != http.StatusOK {
		t.Fatalf("answered %d: %s", recorder.Code, recorder.Body.String())
	}
	var answered directoryDirectMessageResponse
	json.NewDecoder(recorder.Body).Decode(&answered)
	return asked, answered
}

func TestADirectMessageThatMayBeRepeatedCarriesItsSendID(t *testing.T) {
	asked, answered := directMessageThroughChatd(t, map[string]any{
		"senderEmail": "sample@example.com", "recipientEmail": "sample@example.com", "message": "안녕하세요", "sendID": "send-1",
	})

	if len(asked) != 2 || asked[1].capability != "person.message.send" || asked[1].body["sendID"] != "send-1" || asked[1].body["body"] != "안녕하세요" {
		t.Fatalf("expected the send ID to reach the messenger, chatd was asked %+v", asked)
	}
	if answered.MessageID != "event-with-files" {
		t.Fatalf("expected the message chatd answered, got %+v", answered)
	}
}

var keptPhoto = map[string]any{
	"filename": "photo.png", "contentType": "image/png", "address": "http://media.test/media/photo.png", "digest": "digest-of-photo", "sizeBytes": 3,
}

func TestAMemberSendingFilesOpensTheConversationAndSendsIntoItUnderTheirOwnKey(t *testing.T) {
	asked, answered := directMessageThroughChatd(t, map[string]any{
		"senderEmail": "sample@example.com", "recipientEmail": "sample@example.com", "message": "", "attachments": []any{keptPhoto},
	})

	if len(asked) != 2 || asked[0].capability != "dm.ensure" || asked[1].capability != "person.message.send" {
		t.Fatalf("expected the conversation opened and then a message sent into it, chatd was asked %+v", asked)
	}
	secret := buzzidentity.Secret("test-seed", "sample@example.com")
	expectedPubkey, _ := nostr.GetPublicKey(secret)
	if asked[0].body["userSecretHex"] != secret || asked[0].body["counterpartPubkeyHex"] != expectedPubkey {
		t.Fatalf("the conversation was not opened between the sender and the colleague: %+v", asked[0].body)
	}
	sent := asked[1].body
	actor, _ := sent["actor"].(map[string]any)
	if actor["kind"] != "buzz-secret" || actor["secret"] != secret || sent["conversationID"] != "dm-with-files" {
		t.Fatalf("the message was not sent into that conversation as the member: %+v", sent)
	}
	files, _ := sent["attachments"].([]any)
	if len(files) != 1 || files[0].(map[string]any)["digest"] != "digest-of-photo" {
		t.Fatalf("the kept file did not travel with the message: %+v", sent)
	}
	if answered.ChannelID != "dm-with-files" || answered.MessageID != "event-with-files" {
		t.Fatalf("the answer does not name what was sent: %+v", answered)
	}
}

func TestAReplyIsSentIntoTheThreadOfTheirConversation(t *testing.T) {
	asked, _ := directMessageThroughChatd(t, map[string]any{
		"senderEmail": "sample@example.com", "message": "승인", "thread": map[string]string{"channelID": "dm-with-files", "rootMessageID": "root-1"},
	})

	if len(asked) != 2 || asked[1].capability != "person.message.send" || asked[1].body["parentID"] != "root-1" || asked[1].body["body"] != "승인" {
		t.Fatalf("the reply was not sent into the thread: %+v", asked)
	}
	if _, carriesFiles := asked[1].body["attachments"]; carriesFiles {
		t.Fatalf("a reply with no file named an attachment list: %+v", asked[1].body)
	}
}

func TestAMemberSendingOnlyTextStillUsesDirectMessageSend(t *testing.T) {
	asked, _ := directMessageThroughChatd(t, map[string]any{"senderEmail": "sample@example.com", "message": "안녕하세요"})

	if len(asked) != 1 || asked[0].capability != "dm.send" {
		t.Fatalf("a message without files goes out through dm.send alone, chatd was asked %+v", asked)
	}
}

func TestAMessageWithNeitherTextNorFilesIsRefused(t *testing.T) {
	service := buzzKeyTestService(t, "sample@example.com")
	body, _ := json.Marshal(map[string]any{"senderEmail": "sample@example.com", "message": " "})
	recorder := httptest.NewRecorder()
	service.handleDirectoryDirectMessage(recorder, httptest.NewRequest(http.MethodPost, "/admin/api/directory/direct-message", bytes.NewReader(body)))
	if recorder.Code != http.StatusBadRequest {
		t.Fatalf("expected an empty message to be refused, answered %d", recorder.Code)
	}
}
