package capabilityd

import (
	"encoding/json"
	"strings"
	"time"
)

type chatdReaction struct {
	Emoji         string   `json:"emoji"`
	ByExternalIDs []string `json:"byExternalIDs"`
}

type chatdMessageDetails struct {
	EditedAt           string                       `json:"editedAt,omitempty"`
	Mentions           messageMentions              `json:"mentions"`
	Reactions          []chatdReaction              `json:"reactions,omitempty"`
	Attachments        []requesterMessageAttachment `json:"attachments,omitempty"`
	Question           *messageQuestion             `json:"ask,omitempty"`
	AnsweredMessageIDs []string                     `json:"answeredMessageIDs,omitempty"`
	IsCheckpoint       bool                         `json:"isCheckpoint,omitempty"`
	IsFailure          bool                         `json:"isFailure,omitempty"`
	ReplyCount         int                          `json:"replyCount,omitempty"`
	LastReplyAt        string                       `json:"lastReplyAt,omitempty"`
	Webhook            *messageWebhook              `json:"webhook,omitempty"`
}

type messageWebhook struct {
	Name string `json:"name"`
}

type messageMentionsShown struct {
	IsEveryone bool                   `json:"isEveryone,omitempty"`
	People     []messengerPersonShown `json:"people,omitempty"`
}

type messageReactionShown struct {
	Emoji  string                 `json:"emoji"`
	People []messengerPersonShown `json:"people"`
}

type messageAttachmentShown struct {
	FileName    string `json:"fileName"`
	ContentType string `json:"contentType"`
	SizeBytes   int64  `json:"sizeBytes"`
	Digest      string `json:"digest,omitempty"`
}

type messageQuestionOptionShown struct {
	Key           string                 `json:"key"`
	Label         string                 `json:"label"`
	IsRecommended bool                   `json:"isRecommended,omitempty"`
	Fields        []messageQuestionField `json:"fields,omitempty"`
}

type messageQuestionShown struct {
	InteractionID string                       `json:"interactionID"`
	Kind          string                       `json:"kind"`
	AskedPerson   *messengerPersonShown        `json:"askedPerson,omitempty"`
	Options       []messageQuestionOptionShown `json:"options"`
	IsAnswered    bool                         `json:"isAnswered,omitempty"`
	AnsweredKey   string                       `json:"answeredKey,omitempty"`
	Card          json.RawMessage              `json:"card,omitempty"`
}

type messageDetailsShown struct {
	Author             *messengerPersonShown    `json:"author,omitempty"`
	EditedAt           int64                    `json:"editedAt,omitempty"`
	Attachments        []messageAttachmentShown `json:"attachments,omitempty"`
	Reactions          []messageReactionShown   `json:"reactions,omitempty"`
	Mentions           *messageMentionsShown    `json:"mentions,omitempty"`
	Question           *messageQuestionShown    `json:"question,omitempty"`
	AnsweredMessageIDs []string                 `json:"answeredMessageIDs,omitempty"`
	IsCheckpoint       bool                     `json:"isCheckpoint,omitempty"`
	IsFailure          bool                     `json:"isFailure,omitempty"`
	ReplyCount         int                      `json:"replyCount,omitempty"`
	LastReplyAt        int64                    `json:"lastReplyAt,omitempty"`
	Webhook            *messageWebhook          `json:"webhook,omitempty"`
}

func messageDetailsShownTo(names messengerNames, authorAccount string, details chatdMessageDetails, isReadByID bool) messageDetailsShown {
	author := authorShown(names, authorAccount, details.Webhook)
	return messageDetailsShown{
		Author:             &author,
		EditedAt:           millisecondsOf(details.EditedAt),
		Attachments:        attachmentsShown(details.Attachments),
		Reactions:          reactionsShown(names, details.Reactions),
		Mentions:           mentionsShown(names, details.Mentions),
		Question:           questionShown(names, details.Question, isReadByID),
		AnsweredMessageIDs: details.AnsweredMessageIDs,
		IsCheckpoint:       details.IsCheckpoint,
		IsFailure:          details.IsFailure,
		ReplyCount:         details.ReplyCount,
		LastReplyAt:        millisecondsOf(details.LastReplyAt),
		Webhook:            details.Webhook,
	}
}

func authorShown(names messengerNames, authorAccount string, webhook *messageWebhook) messengerPersonShown {
	if webhook != nil {
		return messengerPersonShown{Name: webhook.Name}
	}
	return names.shown(authorAccount)
}

func attachmentsShown(attachments []requesterMessageAttachment) []messageAttachmentShown {
	shown := make([]messageAttachmentShown, 0, len(attachments))
	for _, attachment := range attachments {
		shown = append(shown, attachment.shown())
	}
	return shown
}

func reactionsShown(names messengerNames, reactions []chatdReaction) []messageReactionShown {
	shown := make([]messageReactionShown, 0, len(reactions))
	for _, reaction := range reactions {
		shown = append(shown, messageReactionShown{Emoji: reaction.Emoji, People: names.shownAll(reaction.ByExternalIDs)})
	}
	return shown
}

func mentionsShown(names messengerNames, mentions messageMentions) *messageMentionsShown {
	if len(mentions.ExternalIDs) == 0 && !mentions.IsEveryone {
		return nil
	}
	return &messageMentionsShown{IsEveryone: mentions.IsEveryone, People: names.shownAll(mentions.ExternalIDs)}
}

func questionShown(names messengerNames, question *messageQuestion, isReadByID bool) *messageQuestionShown {
	if question == nil {
		return nil
	}
	shown := messageQuestionShown{InteractionID: question.InteractionID, Kind: question.Kind, Options: optionsShown(question.Options)}
	if strings.TrimSpace(question.TargetExternalID) != "" {
		askedPerson := names.shown(question.TargetExternalID)
		shown.AskedPerson = &askedPerson
	}
	if question.Resolution != nil {
		shown.IsAnswered = true
		shown.AnsweredKey = question.Resolution.Key
	}
	if isReadByID {
		shown.Card = question.Card
	}
	return &shown
}

func optionsShown(options []messageQuestionOption) []messageQuestionOptionShown {
	shown := make([]messageQuestionOptionShown, 0, len(options))
	for _, option := range options {
		shown = append(shown, messageQuestionOptionShown{Key: option.Key, Label: option.Label, IsRecommended: option.IsRecommended, Fields: option.Press.Fields})
	}
	return shown
}

func millisecondsOf(timestamp string) int64 {
	at, errorValue := time.Parse(time.RFC3339Nano, strings.TrimSpace(timestamp))
	if errorValue != nil {
		return 0
	}
	return at.UnixMilli()
}
