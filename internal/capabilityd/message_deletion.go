package capabilityd

import (
	"context"
	"slices"
	"strconv"
	"strings"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

const mostRepliesNamedInARefusal = 25

type chatdMessageRepliesRequest struct {
	ReplyTargetID      string   `json:"replyTargetID,omitempty"`
	MessageIDs         []string `json:"messageIDs"`
	RequesterPubkeyHex string   `json:"requesterPubkeyHex,omitempty"`
	ReadAsRequester    bool     `json:"readAsRequester"`
}

type chatdMessageRepliesResponse struct {
	Replies []chatdMessageReply `json:"replies"`
	IsWhole bool                `json:"isWhole"`
}

type chatdMessageReply struct {
	MessageID           string `json:"messageID"`
	RootMessageID       string `json:"rootMessageID"`
	AuthorPubkeyHex     string `json:"authorPubkeyHex"`
	AuthoredByAssistant bool   `json:"authoredByAssistant"`
}

type messageDeletion struct {
	messageIDs       []string
	messages         map[string]chatdMessageSearchCandidate
	leftOut          []chatdMessageReply
	saidToApproveIt  []chatdMessageReply
	isEveryReplyRead bool
}

func (service Service) messageDeletionOf(ctx context.Context, toolContext capabilities.ToolInvokeContext, change chatdMessageChange, messageIDs []string) (messageDeletion, error) {
	deletion := messageDeletion{messageIDs: messageIDs}
	messages, errorValue := service.messagesByID(ctx, toolContext, messageIDs)
	if errorValue != nil {
		return deletion, errorValue
	}
	deletion.messages = messages
	if len(deletion.missing()) > 0 {
		return deletion, nil
	}
	var under chatdMessageRepliesResponse
	errorValue = service.chatdRequest(ctx, "message.replies", chatdMessageRepliesRequest{
		ReplyTargetID:      change.ReplyTargetID,
		MessageIDs:         messageIDs,
		RequesterPubkeyHex: change.RequesterPubkeyHex,
		ReadAsRequester:    change.ReadAsRequester,
	}, &under)
	if errorValue != nil {
		return deletion, errorValue
	}
	deletion.isEveryReplyRead = under.IsWhole
	for _, reply := range under.Replies {
		switch {
		case deletion.lists(reply.MessageID):
		case isSaidToApproveTheCall(toolContext, change.RequesterPubkeyHex, reply):
			deletion.saidToApproveIt = append(deletion.saidToApproveIt, reply)
		default:
			deletion.leftOut = append(deletion.leftOut, reply)
		}
	}
	return deletion, nil
}

func (service Service) messagesByID(ctx context.Context, toolContext capabilities.ToolInvokeContext, messageIDs []string) (map[string]chatdMessageSearchCandidate, error) {
	response, errorValue := service.readMessages(ctx, toolContext, chatdMessageSearchRequest{MessageIDs: messageIDs, Queries: []string{}, Limit: len(messageIDs)})
	if errorValue != nil {
		return nil, errorValue
	}
	messages := map[string]chatdMessageSearchCandidate{}
	for _, message := range response.Candidates {
		messages[strings.TrimSpace(message.MessageID)] = message
	}
	return messages, nil
}

func isSaidToApproveTheCall(toolContext capabilities.ToolInvokeContext, requesterPubkeyHex string, reply chatdMessageReply) bool {
	if strings.TrimSpace(toolContext.HoldID) == "" {
		return false
	}
	if !strings.HasSuffix(strings.TrimSpace(toolContext.ReplyTargetID), ":"+reply.RootMessageID) {
		return false
	}
	return reply.AuthoredByAssistant || reply.AuthorPubkeyHex == requesterPubkeyHex
}

func (deletion messageDeletion) lists(messageID string) bool {
	return slices.Contains(deletion.messageIDs, strings.TrimSpace(messageID))
}

func (deletion messageDeletion) missing() []string {
	return slices.DeleteFunc(slices.Clone(deletion.messageIDs), func(messageID string) bool {
		_, isFound := deletion.messages[messageID]
		return isFound
	})
}

func (deletion messageDeletion) textsOfTheFirst(limit int) []string {
	texts := []string{}
	for _, messageID := range deletion.messageIDs[:min(limit, len(deletion.messageIDs))] {
		if text := strings.TrimSpace(deletion.messages[messageID].Text); text != "" {
			texts = append(texts, text)
		}
	}
	return texts
}

func (deletion messageDeletion) everyMessageID() []string {
	messageIDs := []string{}
	for _, reply := range deletion.saidToApproveIt {
		messageIDs = append(messageIDs, reply.MessageID)
	}
	return append(messageIDs, deletion.messageIDs...)
}

func (deletion messageDeletion) repliesThenRoots() []string {
	replies, roots := []string{}, []string{}
	for _, messageID := range deletion.everyMessageID() {
		message := deletion.messages[messageID]
		switch {
		case deletion.startsAThread(messageID):
			roots = append(roots, messageID)
		case deletion.goesOnlyWithItsRoot(message):
		default:
			replies = append(replies, messageID)
		}
	}
	return append(replies, roots...)
}

func (deletion messageDeletion) startsAThread(messageID string) bool {
	message, isListed := deletion.messages[messageID]
	return isListed && strings.TrimSpace(message.RootMessageID) == ""
}

func (deletion messageDeletion) goesOnlyWithItsRoot(message chatdMessageSearchCandidate) bool {
	return message.MessageID != "" && !message.Deletable && deletion.lists(message.RootMessageID)
}

func (service Service) messageDeletionRefusal(ctx context.Context, toolContext capabilities.ToolInvokeContext, deletion messageDeletion) (platformToolFailure, bool) {
	if missing := deletion.missing(); len(missing) > 0 {
		return platformToolStaticFailure("not_found", "message_lookup",
			"nothing was deleted: these messages do not exist on this platform or were already deleted: "+strings.Join(missing, ", ")), true
	}
	if len(deletion.leftOut) > 0 {
		return platformToolStaticFailure("replies_left_out", "message_lookup", service.repliesLeftOutMessage(ctx, toolContext, deletion.leftOut)), true
	}
	if !deletion.isEveryReplyRead {
		return platformToolStaticFailure("replies_unread", "message_lookup",
			"nothing was deleted: deleting a message that starts a thread also deletes its replies, and not every reply could be read; delete the replies first"), true
	}
	return platformToolFailure{}, false
}

func (service Service) repliesLeftOutMessage(ctx context.Context, toolContext capabilities.ToolInvokeContext, leftOut []chatdMessageReply) string {
	named := leftOut[:min(mostRepliesNamedInARefusal, len(leftOut))]
	messageIDs := make([]string, 0, len(named))
	for _, reply := range named {
		messageIDs = append(messageIDs, reply.MessageID)
	}
	messages, _ := service.messagesByID(ctx, toolContext, messageIDs)
	lines := []string{"nothing was deleted: deleting a message that starts a thread also deletes every reply under it, and messageIDs leaves out " +
		strconv.Itoa(len(leftOut)) + " of them. Add these IDs if the user wants the replies gone too, otherwise leave out the message they answer:"}
	for _, reply := range named {
		lines = append(lines, reply.MessageID+" (answers "+reply.RootMessageID+") “"+clippedMessagePreview(messages[reply.MessageID].Text)+"”")
	}
	return strings.Join(lines, "\n")
}
