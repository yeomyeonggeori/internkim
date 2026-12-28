package capabilityd

import (
	"encoding/json"
	"io"
	"net/http"
	"reflect"
	"slices"
	"strings"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

func chatdHolding(messages ...chatdMessageSearchCandidate) *standingIn {
	held := slices.Clone(messages)
	return answeringPerCall(func(request *http.Request) (int, string) {
		body, _ := io.ReadAll(request.Body)
		var asked struct {
			MessageID  string   `json:"messageID"`
			MessageIDs []string `json:"messageIDs"`
		}
		_ = json.Unmarshal(body, &asked)
		switch {
		case strings.HasSuffix(request.URL.Path, "/message.search"):
			return http.StatusOK, documentOf(chatdMessageSearchResponse{Candidates: messagesWhere(held, func(message chatdMessageSearchCandidate) bool {
				return slices.Contains(asked.MessageIDs, message.MessageID)
			})})
		case strings.HasSuffix(request.URL.Path, "/message.replies"):
			replies := []chatdMessageReply{}
			for _, message := range messagesWhere(held, func(message chatdMessageSearchCandidate) bool {
				return slices.Contains(asked.MessageIDs, message.RootMessageID)
			}) {
				replies = append(replies, chatdMessageReply{MessageID: message.MessageID, RootMessageID: message.RootMessageID, AuthorPubkeyHex: message.AuthorPubkeyHex, AuthoredByAssistant: message.AuthoredByAssistant})
			}
			return http.StatusOK, documentOf(chatdMessageRepliesResponse{Replies: replies, IsWhole: true})
		case strings.HasSuffix(request.URL.Path, "/message_delete"):
			left := messagesWhere(held, func(message chatdMessageSearchCandidate) bool {
				return message.MessageID != asked.MessageID && message.RootMessageID != asked.MessageID
			})
			if len(left) == len(held) {
				return http.StatusForbidden, `{"error":"message ` + asked.MessageID + ` cannot be read from this relay, so it cannot be changed"}`
			}
			held = left
		}
		return http.StatusOK, `{}`
	})
}

func messagesWhere(messages []chatdMessageSearchCandidate, isKept func(chatdMessageSearchCandidate) bool) []chatdMessageSearchCandidate {
	kept := []chatdMessageSearchCandidate{}
	for _, message := range messages {
		if isKept(message) {
			kept = append(kept, message)
		}
	}
	return kept
}

func documentOf(value any) string {
	document, _ := json.Marshal(value)
	return string(document)
}

var (
	deletionRequest = chatdMessageSearchCandidate{MessageID: "request", ChannelID: "channel-1", AuthorPubkeyHex: requesterPubkeyHex, Deletable: true, Text: "시험 메시지를 지워줘"}
	deletionAsked   = chatdMessageSearchCandidate{MessageID: "question", ChannelID: "channel-1", RootMessageID: "request", AuthoredByAssistant: true, Deletable: true, Text: "지울까요?"}
	deletionAllowed = chatdMessageSearchCandidate{MessageID: "approval", ChannelID: "channel-1", RootMessageID: "request", AuthorPubkeyHex: requesterPubkeyHex, Deletable: true, Text: "승인"}
	colleaguesReply = chatdMessageSearchCandidate{MessageID: "colleague", ChannelID: "channel-1", RootMessageID: "request", AuthorPubkeyHex: colleaguePubkeyHex, Text: "저도 봤어요"}
)

func deletionOfMessages(messageIDs ...string) capabilities.ToolInvokeRequest {
	return askedThroughTheAPI("message_delete", documentOf(map[string]any{"messageIDs": messageIDs}))
}

func approvedInTheThreadOf(rootMessageID string, request capabilities.ToolInvokeRequest) capabilities.ToolInvokeRequest {
	request.Context.OrderedBy = capabilities.OrderedByHold
	request.Context.HoldID = "held-test"
	request.Context.ReplyTargetID = "buzz:channel-1:" + rootMessageID
	return request
}

func deletedBy(t *testing.T, chatd *standingIn, request capabilities.ToolInvokeRequest) capabilities.ToolInvokeResponse {
	t.Helper()
	answered, errorValue := channelService(t, chatd).invokePlatformMessageTool(t.Context(), request)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	return answered
}

func askedToDelete(chatd *standingIn) []string {
	messageIDs := []string{}
	for _, call := range askedOf(chatd, "message_delete") {
		var change chatdMessageChange
		_ = json.Unmarshal([]byte(call.Body), &change)
		messageIDs = append(messageIDs, change.MessageID)
	}
	return messageIDs
}

func TestADeletionThatWouldTakeAnUnlistedReplyDeletesNothingAndNamesIt(t *testing.T) {
	chatd := chatdHolding(deletionRequest, deletionAsked, deletionAllowed)

	answered := deletedBy(t, chatd, deletionOfMessages("request", "question"))

	if answered.ErrorCode != "replies_left_out" || len(askedToDelete(chatd)) != 0 {
		t.Fatalf("answered %+v after asking to delete %v", answered, askedToDelete(chatd))
	}
	if !strings.Contains(answered.Message, "approval (answers request) “승인”") || strings.Contains(answered.Message, "지울까요?") {
		t.Fatalf("the refusal reads %q", answered.Message)
	}
}

func TestAThreadIsDeletedWholeInWhateverOrderItIsListed(t *testing.T) {
	chatd := chatdHolding(deletionRequest, deletionAsked, deletionAllowed)

	answered := deletedBy(t, chatd, deletionOfMessages("request", "question", "approval"))

	expectSucceeded(t, answered)
	if asked := askedToDelete(chatd); !reflect.DeepEqual(asked, []string{"question", "approval", "request"}) {
		t.Fatalf("chatd was asked to delete %v", asked)
	}
	expectResultHolds(t, answered, `"messageIDs":["request","question","approval"]`)
}

func TestAColleaguesListedReplyGoesWithTheMessageItAnswers(t *testing.T) {
	chatd := chatdHolding(deletionRequest, colleaguesReply)

	answered := deletedBy(t, chatd, deletionOfMessages("colleague", "request"))

	expectSucceeded(t, answered)
	if asked := askedToDelete(chatd); !reflect.DeepEqual(asked, []string{"request"}) {
		t.Fatalf("chatd was asked to delete %v", asked)
	}
}

func TestAskingForAndGivingTheApprovalDoesNotStopTheApprovedDeletion(t *testing.T) {
	chatd := chatdHolding(deletionRequest, deletionAsked, deletionAllowed)

	answered := deletedBy(t, chatd, approvedInTheThreadOf("request", deletionOfMessages("request")))

	expectSucceeded(t, answered)
	if asked := askedToDelete(chatd); !reflect.DeepEqual(asked, []string{"question", "approval", "request"}) {
		t.Fatalf("chatd was asked to delete %v", asked)
	}
}

func TestAnApprovedDeletionStillStopsForWhatNobodyApproved(t *testing.T) {
	elsewhere := chatdMessageSearchCandidate{MessageID: "notice", ChannelID: "channel-1", AuthorPubkeyHex: requesterPubkeyHex, Deletable: true, Text: "공지"}
	underNotice := chatdMessageSearchCandidate{MessageID: "own-reply", ChannelID: "channel-1", RootMessageID: "notice", AuthorPubkeyHex: requesterPubkeyHex, Deletable: true, Text: "덧붙입니다"}
	for listed, leftOut := range map[string]string{"request": "colleague", "notice": "own-reply"} {
		chatd := chatdHolding(deletionRequest, colleaguesReply, elsewhere, underNotice)

		answered := deletedBy(t, chatd, approvedInTheThreadOf("request", deletionOfMessages(listed)))

		if answered.ErrorCode != "replies_left_out" || !strings.Contains(answered.Message, leftOut) || len(askedToDelete(chatd)) != 0 {
			t.Fatalf("deleting %s answered %+v", listed, answered)
		}
	}
}

func TestAMessageThatIsAlreadyGoneStopsTheDeletionBeforeItStarts(t *testing.T) {
	chatd := chatdHolding(deletionRequest)

	answered := deletedBy(t, chatd, deletionOfMessages("request", "long-gone"))

	if answered.ErrorCode != "not_found" || !strings.Contains(answered.Message, "long-gone") || len(askedToDelete(chatd)) != 0 {
		t.Fatalf("answered %+v after asking to delete %v", answered, askedToDelete(chatd))
	}
}

func TestADeletionThatStopsHalfwaySaysWhatIsAlreadyGone(t *testing.T) {
	holding := chatdHolding(deletionRequest, deletionAsked, deletionAllowed)
	deletions := 0
	chatd := answeringPerCall(func(request *http.Request) (int, string) {
		if strings.HasSuffix(request.URL.Path, "/message_delete") {
			deletions++
		}
		if deletions > 1 {
			return http.StatusBadGateway, `{"error":"the relay closed"}`
		}
		return holding.answers(request)
	})

	answered := deletedBy(t, chatd, deletionOfMessages("request", "question", "approval"))

	if !answered.IsError || !strings.Contains(answered.Message, "approval: ") || !strings.Contains(answered.Message, "already deleted before it, each with every reply under it: question") {
		t.Fatalf("the failure reads %q", answered.Message)
	}
}

func TestADeletionThatLeavesOutAReplyIsRefusedBeforeAnyoneIsAskedToApproveIt(t *testing.T) {
	resolved, errorValue := channelService(t, chatdHolding(deletionRequest, deletionAsked)).resolveMessageDeleteTarget(t.Context(), channelToolCall("message_delete", `{"messageIDs":["request"]}`))

	if errorValue != nil || !resolved.IsError || resolved.ErrorCode != "replies_left_out" {
		t.Fatalf("the approval target resolved to %+v %v", resolved, errorValue)
	}
}
