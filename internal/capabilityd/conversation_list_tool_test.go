package capabilityd

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/agentname"
)

const (
	departedPubkeyHex  = "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc"
	theAgentsPubkeyHex = "dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd"
)

func answeringConversationsAsTheRequester(request *http.Request) (int, string) {
	if !strings.HasSuffix(request.URL.Path, "/requester.conversations.list") {
		return http.StatusOK, `{}`
	}
	return http.StatusOK, `{"conversations":[
		{"id":"channel-quiet","name":"조용한-방","kind":"group"},
		{"id":"dm-colleague","name":"bbbb","kind":"dm","participantExternalIDs":["` + requesterPubkeyHex + `","` + strings.ToUpper(colleaguePubkeyHex) + `"],"lastMessageAt":"2026-12-15T09:00:00.000Z"},
		{"id":"dm-agent","name":"fb4600b0","kind":"dm","participantExternalIDs":["` + requesterPubkeyHex + `","` + theAgentsPubkeyHex + `"],"isWithTheAgent":true,"lastMessageAt":"2026-12-14T09:00:00.000Z"},
		{"id":"channel-busy","name":"전사-공지","kind":"group","lastMessageAt":"2026-12-16T09:00:00.000Z"},
		{"id":"channel-hidden","name":"숨긴-방","kind":"group","isHidden":true,"lastMessageAt":"2026-12-16T10:00:00.000Z"},
		{"id":"dm-departed","name":"최견본","kind":"dm","participantExternalIDs":["` + requesterPubkeyHex + `","` + departedPubkeyHex + `"],"lastMessageAt":"2026-12-16T11:00:00.000Z"},
		{"id":"dm-several","name":"여럿","kind":"dm","participantExternalIDs":["` + requesterPubkeyHex + `","` + colleaguePubkeyHex + `","` + departedPubkeyHex + `"],"lastMessageAt":"2026-12-16T12:00:00.000Z"},
		{"id":"channel-also-quiet","name":"가나다-방","kind":"group"}
	]}`
}

func answeringTheDirectoryWithMessengerAccounts(request *http.Request) (int, string) {
	if strings.HasSuffix(request.URL.Path, "/directory/people") {
		return http.StatusOK, `{"people":[{"memberID":"person-2","email":"colleague@example.com","name":"박예시","messenger":{"buzz":"` + colleaguePubkeyHex + `"}}]}`
	}
	if strings.HasSuffix(request.URL.Path, "/directory/buzz-key") {
		io.Copy(io.Discard, request.Body)
		return http.StatusOK, `{"pubkeyHex":"` + requesterPubkeyHex + `"}`
	}
	return http.StatusNotFound, `{}`
}

func conversationService(t *testing.T) Service {
	t.Helper()
	return serviceReaching(t, map[gateBackend]*standingIn{
		chatdOverHTTP:    answeringPerCall(answeringConversationsAsTheRequester),
		blueclawOverHTTP: answering(memberPolicyFor("person-1", "member@example.com")),
		admindOverHTTP:   answeringPerCall(answeringTheDirectoryWithMessengerAccounts),
	})
}

func listConversations(t *testing.T, service Service, input string) conversationListResult {
	t.Helper()
	answered, errorValue := service.invokeConversationListTool(context.Background(), channelToolCall(conversationListToolName, input))
	if errorValue != nil || answered.IsError {
		t.Fatalf("expected conversations, got %+v %v", answered, errorValue)
	}
	var result conversationListResult
	if errorValue := json.Unmarshal(answered.Result, &result); errorValue != nil {
		t.Fatal(errorValue)
	}
	return result
}

func conversationIDs(conversations []listedConversation) string {
	identifiers := []string{}
	for _, conversation := range conversations {
		identifiers = append(identifiers, conversation.ConversationID)
	}
	return strings.Join(identifiers, ",")
}

func TestConversationsAreListedNewestFirstWithTheSilentOnesLastByName(t *testing.T) {
	result := listConversations(t, conversationService(t), `{}`)

	if got := conversationIDs(result.Conversations); got != "channel-busy,dm-colleague,dm-agent,channel-also-quiet,channel-quiet" {
		t.Fatalf("expected newest first and the silent ones last by name, got %s", got)
	}
	if result.TotalCount != 5 {
		t.Fatalf("expected five conversations the requester can send to, got %d", result.TotalCount)
	}
}

func TestEachConversationSaysHowToAddressIt(t *testing.T) {
	result := listConversations(t, conversationService(t), `{}`)

	byID := map[string]listedConversation{}
	for _, conversation := range result.Conversations {
		byID[conversation.ConversationID] = conversation
	}
	colleague := byID["dm-colleague"]
	if colleague.Kind != "person" || colleague.PersonID != "person-2" || colleague.Name != "박예시" || colleague.LastMessageAt != "2026-12-15T09:00:00Z" {
		t.Fatalf("expected the colleague named as the directory names them, got %+v", colleague)
	}
	if agent := byID["dm-agent"]; agent.Kind != "agent" || agent.PersonID != "" || agent.Name != agentname.Primary {
		t.Fatalf("expected the conversation with the agent marked as such, got %+v", agent)
	}
	if channel := byID["channel-quiet"]; channel.Kind != "channel" || channel.LastMessageAt != "" {
		t.Fatalf("expected a channel without a message to carry no time, got %+v", channel)
	}
}

func TestConversationsNoMessageCanReachAreLeftOut(t *testing.T) {
	result := listConversations(t, conversationService(t), `{}`)

	for _, left := range []string{"channel-hidden", "dm-departed", "dm-several"} {
		if strings.Contains(conversationIDs(result.Conversations), left) {
			t.Fatalf("expected %s left out, got %s", left, conversationIDs(result.Conversations))
		}
	}
}

func TestHiddenConversationsAndThoseOfPeopleWhoLeftAreListedOnRequest(t *testing.T) {
	result := listConversations(t, conversationService(t), `{"includeHidden":true}`)

	listed := map[string]listedConversation{}
	for _, conversation := range result.Conversations {
		listed[conversation.ConversationID] = conversation
	}
	if !listed["channel-hidden"].IsHidden || listed["channel-busy"].IsHidden {
		t.Fatalf("expected only the hidden one marked hidden, got %+v", result.Conversations)
	}
	if departed := listed["dm-departed"]; departed.Name != "최견본" || departed.PersonID != "" {
		t.Fatalf("expected the departed colleague named without a personID, got %+v", departed)
	}
}

func TestAListedConversationSaysWhatIsUnreadAndWhoCanFindIt(t *testing.T) {
	chatd := answeringPerCall(func(*http.Request) (int, string) {
		return http.StatusOK, `{"conversations":[
			{"id":"channel-a","name":"재무","description":"재무팀 방","kind":"group","isPrivate":true,"unread":{"status":"exact","value":3},"lastMessageAt":"2026-12-16T09:00:00.000Z"},
			{"id":"channel-b","name":"잡담","kind":"group","unread":{"status":"exact","value":0},"lastMessageAt":"2026-12-15T09:00:00.000Z"},
			{"id":"channel-c","name":"공지","kind":"group"}
		]}`
	})

	conversations := listConversations(t, messengerServiceWithAccounts(t, chatd), `{}`).Conversations

	if private := conversations[0]; *private.UnreadCount != 3 || private.Visibility != channelPrivate || private.Description != "재무팀 방" {
		t.Fatalf("expected the private channel with its unread messages, got %+v", private)
	}
	if read := conversations[1]; read.UnreadCount == nil || *read.UnreadCount != 0 || read.Visibility != channelOpen {
		t.Fatalf("expected nothing unread said as zero, got %+v", read)
	}
	if conversations[2].UnreadCount != nil {
		t.Fatalf("expected a count the messenger did not give left out, got %+v", conversations[2])
	}
}

func TestAConversationLimitKeepsTheNewestAndCountsThemAll(t *testing.T) {
	result := listConversations(t, conversationService(t), `{"limit":2}`)

	if got := conversationIDs(result.Conversations); got != "channel-busy,dm-colleague" || result.TotalCount != 5 {
		t.Fatalf("expected the two newest of five, got %s of %d", got, result.TotalCount)
	}
}

func TestAConversationPageLargerThanAHundredIsRefused(t *testing.T) {
	answered, _ := conversationService(t).invokeConversationListTool(context.Background(),
		channelToolCall(conversationListToolName, `{"limit":101}`))

	if !answered.IsError || answered.ErrorCode != "invalid_input" {
		t.Fatalf("expected the limit refused as input, got %+v", answered)
	}
}

func answeringManyConversationsAsTheRequester(request *http.Request) (int, string) {
	if !strings.HasSuffix(request.URL.Path, "/requester.conversations.list") {
		return http.StatusOK, `{}`
	}
	return http.StatusOK, `{"conversations":[
		{"id":"channel-e","name":"같은-방","kind":"group","lastMessageAt":"2026-12-16T09:00:00.000Z"},
		{"id":"channel-g","name":"조용한-방","kind":"group"},
		{"id":"channel-c","name":"같은-방","kind":"group","lastMessageAt":"2026-12-16T09:00:00.000Z"},
		{"id":"channel-a","name":"새-방","kind":"group","lastMessageAt":"2026-12-16T10:00:00.000Z"},
		{"id":"channel-f","name":"조용한-방","kind":"group"},
		{"id":"channel-d","name":"다른-방","kind":"group","lastMessageAt":"2026-12-16T09:00:00.000Z"},
		{"id":"channel-h","name":"가나다-방","kind":"group"}
	]}`
}

func pagingConversationService(t *testing.T) Service {
	t.Helper()
	return serviceReaching(t, map[gateBackend]*standingIn{
		chatdOverHTTP:    answeringPerCall(answeringManyConversationsAsTheRequester),
		blueclawOverHTTP: answering(memberPolicyFor("person-1", "member@example.com")),
		admindOverHTTP:   answeringPerCall(answeringTheDirectoryWithMessengerAccounts),
	})
}

func TestConversationPagesHoldEveryConversationOnceInOrder(t *testing.T) {
	service := pagingConversationService(t)

	for _, limit := range []int{1, 2, 3} {
		identifiers := []string{}
		cursor := ""
		for page := 0; page < 10; page++ {
			input, _ := json.Marshal(map[string]any{"limit": limit, "cursor": cursor})
			result := listConversations(t, service, string(input))
			if result.TotalCount != 7 {
				t.Fatalf("expected seven conversations in all on every page, got %d", result.TotalCount)
			}
			identifiers = append(identifiers, conversationIDs(result.Conversations))
			cursor = result.NextCursor
			if cursor == "" {
				break
			}
		}
		if got := strings.Join(identifiers, ","); got != "channel-a,channel-c,channel-e,channel-d,channel-h,channel-f,channel-g" {
			t.Fatalf("expected every conversation once in order with pages of %d, got %s", limit, got)
		}
	}
}

func TestTheLastConversationPageGivesNoCursor(t *testing.T) {
	result := listConversations(t, pagingConversationService(t), `{"limit":7}`)

	if result.NextCursor != "" || len(result.Conversations) != 7 {
		t.Fatalf("expected one whole page without a cursor, got %+v", result)
	}
}

func TestAConversationCursorNoResultGaveIsRefused(t *testing.T) {
	for _, cursor := range []string{"not-a-cursor", encodeConversationListCursor(listedConversation{}), "eyJsYXN0TWVzc2FnZUF0IjoibGF0ZXIiLCJjb252ZXJzYXRpb25JRCI6ImMifQ"} {
		answered, _ := pagingConversationService(t).invokeConversationListTool(context.Background(),
			channelToolCall(conversationListToolName, `{"cursor":"`+cursor+`"}`))

		if !answered.IsError || answered.ErrorCode != "invalid_input" || !strings.Contains(answered.Message, "cursor") {
			t.Fatalf("expected cursor %q refused as input, got %+v", cursor, answered)
		}
	}
}

func TestTheAgentIsOrderedAndPagedByTheNameItIsShownUnder(t *testing.T) {
	sameTime := `"lastMessageAt":"2026-12-16T09:00:00.000Z"`
	chatd := answeringPerCall(func(request *http.Request) (int, string) {
		if !strings.HasSuffix(request.URL.Path, "/requester.conversations.list") {
			return http.StatusOK, `{}`
		}
		return http.StatusOK, `{"conversations":[
			{"id":"channel-after","name":"나-방","kind":"group",` + sameTime + `},
			{"id":"dm-agent","name":"fb4600b0","kind":"dm","participantExternalIDs":["` + requesterPubkeyHex + `","` + theAgentsPubkeyHex + `"],"isWithTheAgent":true,` + sameTime + `},
			{"id":"channel-before","name":"가-방","kind":"group",` + sameTime + `}
		]}`
	})
	service := serviceReaching(t, map[gateBackend]*standingIn{
		chatdOverHTTP:    chatd,
		blueclawOverHTTP: answering(memberPolicyFor("person-1", "member@example.com")),
		admindOverHTTP:   answeringPerCall(answeringTheDirectoryWithMessengerAccounts),
	})

	identifiers := []string{}
	cursor := ""
	for page := 0; page < 5; page++ {
		input, _ := json.Marshal(map[string]any{"limit": 1, "cursor": cursor})
		result := listConversations(t, service, string(input))
		identifiers = append(identifiers, conversationIDs(result.Conversations))
		cursor = result.NextCursor
		if cursor == "" {
			break
		}
	}

	if got := strings.Join(identifiers, ","); got != "channel-before,dm-agent,channel-after" {
		t.Fatalf("expected the agent placed by %s across pages, got %s", agentname.Primary, got)
	}
}
