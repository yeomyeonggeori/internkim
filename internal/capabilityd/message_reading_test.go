package capabilityd

import (
	"context"
	"encoding/json"
	"net/http"
	"reflect"
	"strings"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/agentname"
	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

const questionAsMessage = `{"messageID":"post-question","channelID":"channel-1","rootMessageID":"post-root","authorPubkeyHex":"` + theAgentsPubkeyHex + `","authoredByAssistant":true,"createdAt":1788000000000,"text":"어느 날로 옮길까요?","editedAt":"2026-08-29T09:20:00.000Z",
	"mentions":{"externalIDs":["` + colleaguePubkeyHex + `"],"isEveryone":false},
	"reactions":[{"emoji":"👍","byExternalIDs":["` + colleaguePubkeyHex + `","` + departedPubkeyHex + `"]}],
	"attachments":[{"id":"https://buzz.example.com/media/aa.pdf","filename":"일정.pdf","contentType":"application/pdf","sizeBytes":12,"digest":"aa"}],
	"ask":{"interactionID":"ask-1","kind":"choice","targetExternalID":"` + colleaguePubkeyHex + `","options":[{"key":"monday","label":"월요일","isRecommended":true,"press":{"values":{"room":null},"fields":[{"name":"room","choices":["큰 회의실","작은 회의실"]}]}},{"key":"later","label":"나중에","isRecommended":false,"press":{"values":{},"fields":[]}}],"card":[{"surfaceUpdate":{}}],"resolution":{"key":"monday"}}}`

func answeringAQuestion(request *http.Request) (int, string) {
	if strings.HasSuffix(request.URL.Path, "/message.search") {
		return http.StatusOK, `{"channelID":"channel-1","agentPubkeyHex":"` + theAgentsPubkeyHex + `","readAt":"2026-12-16T09:00:00.000Z","candidates":[` + questionAsMessage + `]}`
	}
	return answeringChannelsAsTheRequester(request)
}

func messengerServiceWithAccounts(t *testing.T, chatd *standingIn) Service {
	t.Helper()
	return serviceReaching(t, map[gateBackend]*standingIn{
		chatdOverHTTP:    chatd,
		blueclawOverHTTP: answering(memberPolicyFor("person-1", "member@example.com")),
		admindOverHTTP:   answeringPerCall(answeringTheDirectoryWithMessengerAccounts),
	})
}

func searchMessages(t *testing.T, chatd *standingIn, input string) platformMessageSearchResult {
	t.Helper()
	answered, errorValue := messengerServiceWithAccounts(t, chatd).invokePlatformMessageSearch(context.Background(), askedThroughTheAPI("message_search", input))
	if errorValue != nil || answered.IsError {
		t.Fatalf("expected messages, got %+v %v", answered, errorValue)
	}
	var result platformMessageSearchResult
	if errorValue := json.Unmarshal(answered.Result, &result); errorValue != nil {
		t.Fatal(errorValue)
	}
	return result
}

func TestAReadMessageSaysWhoWroteItAndWhatItCarries(t *testing.T) {
	result := searchMessages(t, answeringPerCall(answeringAQuestion), `{"scope":"channel","channelName":"전사-공지"}`)

	message := result.Candidates[0]
	if message.Author == nil || message.Author.Name != agentname.Primary || message.Author.PersonID != "" {
		t.Fatalf("expected the agent named without a personID, got %+v", message.Author)
	}
	if message.Mentions == nil || message.Mentions.People[0] != (messengerPersonShown{PersonID: "person-2", Name: "박예시"}) {
		t.Fatalf("expected the colleague mentioned by name and personID, got %+v", message.Mentions)
	}
	if people := message.Reactions[0].People; len(people) != 2 || people[0].PersonID != "person-2" || people[1] != (messengerPersonShown{Name: departedPubkeyHex[:unnamedAccountLength]}) {
		t.Fatalf("expected who reacted, with an unknown account by the start of its key, got %+v", people)
	}
	if message.Attachments[0] != (messageAttachmentShown{FileName: "일정.pdf", ContentType: "application/pdf", SizeBytes: 12, Digest: "aa"}) {
		t.Fatalf("expected the file by the name message_attachment_download takes, got %+v", message.Attachments)
	}
	if message.EditedAt != 1787995200000 {
		t.Fatalf("expected when it was edited in milliseconds, got %d", message.EditedAt)
	}
	if message.Question == nil || !message.Question.IsAnswered || message.Question.AnsweredKey != "monday" || message.Question.AskedPerson.PersonID != "person-2" {
		t.Fatalf("expected the question with its answer, got %+v", message.Question)
	}
	if options := message.Question.Options; len(options) != 2 || !options[0].IsRecommended || options[0].Fields[0].Name != "room" || len(options[0].Fields[0].Choices) != 2 || len(options[1].Fields) != 0 {
		t.Fatalf("expected each option with the fields message_question_answer fills in, got %+v", options)
	}
}

func TestAMessageLeavesOutWhatItDoesNotCarry(t *testing.T) {
	chatd := answeringPerCall(func(request *http.Request) (int, string) {
		if !strings.HasSuffix(request.URL.Path, "/message.search") {
			return answeringChannelsAsTheRequester(request)
		}
		return http.StatusOK, `{"channelID":"channel-1","agentPubkeyHex":"` + theAgentsPubkeyHex + `","candidates":[
			{"messageID":"post-plain","channelID":"channel-1","authorPubkeyHex":"` + colleaguePubkeyHex + `","authoredByAssistant":false,"editable":false,"deletable":false,"createdAt":1788000000000,"text":"네","mentions":{"externalIDs":[],"isEveryone":false},"reactions":[],"attachments":[],"replyCount":0},
			{"messageID":"post-everyone","channelID":"channel-1","authorPubkeyHex":"` + colleaguePubkeyHex + `","createdAt":1788000000000,"text":"모두 봐 주세요","mentions":{"externalIDs":[],"isEveryone":true},"reactions":[],"attachments":[]},
			{"messageID":"post-question","channelID":"channel-1","authorPubkeyHex":"` + theAgentsPubkeyHex + `","authoredByAssistant":true,"createdAt":1788000000000,"text":"보낼까요?","mentions":{"externalIDs":["` + colleaguePubkeyHex + `"],"isEveryone":false},"reactions":[],"attachments":[],"ask":{"interactionID":"ask-2","kind":"approval","targetExternalID":"` + colleaguePubkeyHex + `","options":[{"key":"approve","label":"승인","isRecommended":false}]}}]}`
	})

	answered, errorValue := messengerServiceWithAccounts(t, chatd).invokePlatformMessageSearch(context.Background(), askedThroughTheAPI("message_search", `{"scope":"channel","channelName":"전사-공지"}`))
	if errorValue != nil {
		t.Fatal(errorValue)
	}

	var result struct {
		Candidates []json.RawMessage `json:"candidates"`
	}
	if errorValue := json.Unmarshal(answered.Result, &result); errorValue != nil {
		t.Fatal(errorValue)
	}
	person := `{"personID":"person-2","name":"박예시"}`
	for position, expected := range []string{
		`{"messageID":"post-plain","channelID":"channel-1","authoredBy":"anyone","userID":"` + colleaguePubkeyHex + `","createdAt":1788000000000,"text":"네","author":` + person + `}`,
		`{"messageID":"post-everyone","channelID":"channel-1","authoredBy":"anyone","userID":"` + colleaguePubkeyHex + `","createdAt":1788000000000,"text":"모두 봐 주세요","author":` + person + `,"mentions":{"isEveryone":true}}`,
		`{"messageID":"post-question","channelID":"channel-1","authoredBy":"assistant","userID":"` + theAgentsPubkeyHex + `","createdAt":1788000000000,"text":"보낼까요?","author":{"name":"` + agentname.Primary + `"},"mentions":{"people":[` + person + `]},"question":{"interactionID":"ask-2","kind":"approval","askedPerson":` + person + `,"options":[{"key":"approve","label":"승인"}]}}`,
	} {
		if carried := result.Candidates[position]; !reflect.DeepEqual(decodedJSON(t, carried), decodedJSON(t, []byte(expected))) {
			t.Errorf("expected nothing empty or false,\nwant %s\n got %s", expected, carried)
		}
	}
}

func decodedJSON(t *testing.T, document []byte) map[string]any {
	t.Helper()
	var decoded map[string]any
	if errorValue := json.Unmarshal(document, &decoded); errorValue != nil {
		t.Fatal(errorValue)
	}
	return decoded
}

func TestAMessageListedWithoutQueriesIsWholeAndAMatchIsAPreview(t *testing.T) {
	listed := searchMessages(t, answeringPerCall(answeringAQuestion), `{"scope":"channel","channelName":"전사-공지"}`).Candidates[0]
	matched := searchMessages(t, answeringPerCall(answeringAQuestion), `{"scope":"channel","channelName":"전사-공지","queries":["옮길까요"]}`).Candidates[0]

	if listed.Text != "어느 날로 옮길까요?" || listed.Preview != "" {
		t.Fatalf("expected a listed message whole, got text %q and preview %q", listed.Text, listed.Preview)
	}
	if matched.Text != "" || matched.Preview == "" {
		t.Fatalf("expected a match as a preview, got text %q and preview %q", matched.Text, matched.Preview)
	}
}

func TestAQuestionCardIsCarriedOnlyByAMessageReadByItsID(t *testing.T) {
	listed := searchMessages(t, answeringPerCall(answeringAQuestion), `{"scope":"channel","channelName":"전사-공지"}`).Candidates[0]
	read := searchMessages(t, answeringPerCall(answeringAQuestion), `{"messageIDs":["post-question"]}`).Candidates[0]

	if len(listed.Question.Card) != 0 || len(read.Question.Card) == 0 {
		t.Fatalf("expected the card only in the message read by its ID, got %s and %s", listed.Question.Card, read.Question.Card)
	}
}

func TestAThreadIsReadFromAnyOfItsMessages(t *testing.T) {
	chatd := answeringPerCall(answeringAQuestion)

	searchMessages(t, chatd, `{"threadMessageID":"post-question"}`)

	asked := searchAskedOfChatd(t, chatd)
	if len(asked) != 2 || asked[1].ChannelID != "channel-1" || asked[1].RootMessageID != "post-root" || !asked[1].ReadAsRequester {
		t.Fatalf("expected the thread's channel and root read as the requester, got %+v", asked)
	}
}

func TestAThreadIsNotReadUnderAnotherConversationsName(t *testing.T) {
	chatd := answeringPerCall(answeringAQuestion)

	answered, _ := messengerServiceWithAccounts(t, chatd).invokePlatformMessageSearch(context.Background(),
		askedThroughTheAPI("message_search", `{"scope":"channel","channelID":"channel-2","threadMessageID":"post-question"}`))

	if !answered.IsError || answered.ErrorCode != "thread_elsewhere" {
		t.Fatalf("expected the mismatch refused, got %+v", answered)
	}
}

func TestThreadRootsAndChangesAreAskedOfChatdAsGiven(t *testing.T) {
	chatd := answeringPerCall(answeringAQuestion)

	result := searchMessages(t, chatd, `{"scope":"channel","channelName":"전사-공지","threadRootsOnly":true}`)
	searchMessages(t, chatd, `{"scope":"channel","channelName":"전사-공지","changedSince":"2026-12-16T09:00:00.000Z"}`)

	asked := searchAskedOfChatd(t, chatd)
	if !asked[0].ThreadRootsOnly || asked[1].ChangedSince != "2026-12-16T09:00:00.000Z" {
		t.Fatalf("expected both readings carried, got %+v", asked)
	}
	if result.ReadAt != "2026-12-16T09:00:00.000Z" {
		t.Fatalf("expected when it was read, for the next changedSince, got %q", result.ReadAt)
	}
}

func TestReadingsThatContradictEachOtherAreRefused(t *testing.T) {
	for _, input := range []string{
		`{"threadRootsOnly":true,"queries":["회의"]}`,
		`{"threadRootsOnly":true,"threadMessageID":"post-1"}`,
		`{"messageIDs":["post-1"],"changedSince":"2026-12-16T09:00:00Z"}`,
		`{"changedSince":"yesterday"}`,
	} {
		chatd := answeringPerCall(answeringAQuestion)

		answered, _ := messengerServiceWithAccounts(t, chatd).invokePlatformMessageSearch(context.Background(), askedThroughTheAPI("message_search", input))

		if answered.Outcome != capabilities.ToolOutcomeFailed || len(chatd.asked) != 0 {
			t.Errorf("expected %s refused before chatd is asked, got %+v and %+v", input, answered, chatd.asked)
		}
	}
}
