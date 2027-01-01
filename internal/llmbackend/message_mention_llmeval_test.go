//go:build llmeval

package llmbackend

import (
	"context"
	"encoding/json"
	"regexp"
	"strings"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

const mentionAttempts = 3

func TestOpenRouterLiveWritesAMentionWhereOneIsAskedFor(t *testing.T) {
	for name, attempt := range map[string]struct {
		prompt   string
		mentions []string
		isPlain  bool
	}{
		"tag one person in a shared note": {
			prompt: "광장 채널에 예시 님 태그해서 정부 GPU 지원 접수가 어제 시작됐다고 공유해줘. 지원 신청 검토도 부탁한다고 써줘.", mentions: []string{"<@(박)?예시>"}},
		"mention two people": {
			prompt: "광장 채널에 박예시님이랑 최견본님 멘션해서 내일 회의가 오후 4시로 옮겨졌다고 올려줘.", mentions: []string{"<@(박)?예시>", "<@(최)?견본>"}},
		"call the whole channel": {
			prompt: "광장 채널에 전체 멘션으로 오늘 저녁 8시에 서버 점검이 있다고 알려줘.", mentions: []string{"<@everyone>"}},
		"a direct message mentions nobody": {
			prompt: "박예시님한테 DM으로 내일 회의가 오후 4시로 옮겨졌다고 전해줘.", isPlain: true},
	} {
		t.Run(name, func(t *testing.T) {
			for range mentionAttempts {
				message := messageSentFor(t, attempt.prompt)
				t.Logf("%q", message)
				if attempt.isPlain && strings.Contains(message, "<@") {
					t.Errorf("a direct message already reaches its reader, got %q", message)
				}
				for _, mention := range attempt.mentions {
					if !regexp.MustCompile(mention).MatchString(message) {
						t.Errorf("expected %s in %q", mention, message)
					}
				}
			}
		})
	}
}

const sampleMentionDirectory = `{"people":[{"personID":"person-2","name":"박예시","email":"yesi@example.com","mention":"@박예시","handle":"@yesi","employmentStatus":"active"},{"personID":"person-3","name":"최견본","email":"gyeonbon@example.com","mention":"@최견본","handle":"@gyeonbon","employmentStatus":"active"}],"requesterID":"person-1","totalCount":2}`

var mentionLookupAnswers = map[string]string{
	"person_list":    sampleMentionDirectory,
	"message_search": `{"scope":"channel","queries":[],"authoredBy":"anyone","messageIDs":[],"candidates":[],"hasMore":false}`,
}

const mentionStepLimit = 4

type messengerAction struct {
	ToolName  string `json:"toolName"`
	ToolInput struct {
		Message string `json:"message"`
	} `json:"toolInput"`
}

func messageSentFor(t *testing.T, prompt string) string {
	t.Helper()
	messages := []Message{{Role: "user", Content: prompt}}
	for range mentionStepLimit {
		action, content := nextMessengerAction(t, messages)
		if action.ToolName == "message_send" {
			return action.ToolInput.Message
		}
		answer, isLookup := mentionLookupAnswers[action.ToolName]
		if !isLookup {
			t.Fatalf("expected a lookup or message_send, got %s", content)
		}
		messages = append(messages, Message{Role: "assistant", Content: content}, Message{Role: "user", Content: action.ToolName + " answered: " + answer})
	}
	t.Fatalf("nothing was sent within %d steps", mentionStepLimit)
	return ""
}

func nextMessengerAction(t *testing.T, messages []Message) (messengerAction, string) {
	t.Helper()
	backend, _ := liveOpenRouterBackendFromEnv(t)
	messenger := []capabilities.Descriptor{}
	for _, name := range []string{"message_send", "message_update", "message_search", "person_list"} {
		messenger = append(messenger, findLiveDescriptor(t, capabilities.DefaultToolDescriptors(), name))
	}
	response, errorValue := backend.CompleteStructured(context.Background(), StructuredRequest{
		Messages: messages,
		StructuredOutputSchema: StructuredOutputSchema{
			Name:               "bluecollar_agent_turn_action",
			Document:           testActionSchemaForDescriptors(t, messenger),
			IsStrictlyEnforced: true,
		},
	})
	if errorValue != nil {
		t.Fatalf("live tool call failed: %v", errorValue)
	}
	var action messengerAction
	if errorValue := json.Unmarshal([]byte(response.Content), &action); errorValue != nil {
		t.Fatalf("could not parse action %q: %v", response.Content, errorValue)
	}
	return action, response.Content
}
