package capabilityd

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"testing"
)

func inboxItem(messageID string, postedAt string) string {
	return fmt.Sprintf(`{"reason":"direct","isUnread":false,"message":{"id":"%s","conversationID":"dm-1","authorExternalID":"%s","body":"%s","postedAt":"%s","attachments":[]}}`,
		messageID, colleaguePubkeyHex, messageID, postedAt)
}

func answeringAnInboxInPages(request *http.Request) (int, string) {
	if !strings.HasSuffix(request.URL.Path, "/requester.inbox.list") {
		return answeringChannelsAsTheRequester(request)
	}
	return http.StatusOK, `{"items":[` + strings.Join([]string{
		inboxItem("post-4", "2026-12-16T09:00:02.000Z"),
		inboxItem("post-3", "2026-12-16T09:00:01.000Z"),
		inboxItem("post-2", "2026-12-16T09:00:01.000Z"),
		inboxItem("post-1", "2026-12-16T09:00:01.000Z"),
	}, ",") + `],"hasMoreBefore":false}`
}

func TestAnInboxPageGoesOnFromTheSameSecondWithoutRepeating(t *testing.T) {
	chatd := answeringPerCall(answeringAnInboxInPages)
	service := messengerServiceWithAccounts(t, chatd)

	first := inboxAnswered(t, service, `{"limit":2}`)
	second := inboxAnswered(t, service, `{"limit":1,"cursor":"`+first.NextCursor+`"}`)

	if inboxMessageIDs(first) != "post-4,post-3" || !strings.Contains(askedOf(chatd, "requester.inbox.list")[1].Body, "2026-12-16T09:00:01.000Z") {
		t.Fatalf("expected the newest two and a cursor at the last one's second, got %+v", first)
	}
	if ids := inboxMessageIDs(second); strings.Contains(ids, "post-3") {
		t.Fatalf("expected nothing the first page held, got %s", ids)
	}
	if first.Items[0].Author != (messengerPersonShown{PersonID: "person-2", Name: "박예시"}) || first.Items[0].ConversationName != "박예시" {
		t.Fatalf("expected the author and the direct conversation named, got %+v", first.Items[0])
	}
}

func TestAnInboxCursorKeepsEveryMessageOfItsSecond(t *testing.T) {
	inbox := chatdInbox{HasMoreBefore: true}
	for _, messageID := range []string{"post-3", "post-2", "post-1"} {
		var item chatdInboxItem
		if errorValue := json.Unmarshal([]byte(inboxItem(messageID, "2026-12-16T09:00:01.000Z")), &item); errorValue != nil {
			t.Fatal(errorValue)
		}
		inbox.Items = append(inbox.Items, item)
	}

	_, cursor := pageOfInbox(inbox, messageInboxPosition{}, 2)
	afterFirst, _ := decodeMessageInboxCursor(cursor)
	page, cursor := pageOfInbox(inbox, afterFirst, 2)
	afterSecond, _ := decodeMessageInboxCursor(cursor)
	_, cursor = pageOfInbox(inbox, afterSecond, 2)
	afterThird, _ := decodeMessageInboxCursor(cursor)

	if len(page) != 1 || page[0].Message.ID != "post-1" || len(afterSecond.SeenMessageIDs) != 3 {
		t.Fatalf("expected only the unseen message and all three remembered, got %+v and %+v", page, afterSecond)
	}
	if afterThird.Until != "2026-12-16T09:00:00Z" {
		t.Fatalf("a second read to its end moves on to the one before, got %+v", afterThird)
	}
}

func TestTheInboxIsNotReadThroughTheAgent(t *testing.T) {
	chatd := answeringPerCall(answeringAnInboxInPages)

	answered, _ := messengerServiceWithAccounts(t, chatd).invokeMessageInboxListTool(context.Background(), channelToolCall(messageInboxListToolName, `{}`))

	if !answered.IsError || answered.ErrorCode != "requester_only" || len(chatd.asked) != 0 {
		t.Fatalf("expected the agent refused before anything is read, got %+v and %+v", answered, chatd.asked)
	}
}

func inboxAnswered(t *testing.T, service Service, input string) messageInboxResult {
	t.Helper()
	answered, errorValue := service.invokeMessageInboxListTool(context.Background(), askedThroughTheAPI(messageInboxListToolName, input))
	if errorValue != nil || answered.IsError {
		t.Fatalf("expected an inbox, got %+v %v", answered, errorValue)
	}
	var result messageInboxResult
	if errorValue := json.Unmarshal(answered.Result, &result); errorValue != nil {
		t.Fatal(errorValue)
	}
	return result
}

func inboxMessageIDs(result messageInboxResult) string {
	ids := []string{}
	for _, item := range result.Items {
		ids = append(ids, item.MessageID)
	}
	return strings.Join(ids, ",")
}
