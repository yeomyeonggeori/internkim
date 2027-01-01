package capabilityd

import (
	"context"
	"fmt"
	"regexp"
	"slices"
	"strings"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

const (
	agentMentionHint    = "agent"
	everyoneMentionHint = "everyone"
	everyoneMentionName = "all"
)

var writtenMention = regexp.MustCompile(`<@([^<>\s][^<>\n]*)>`)

type messageMentions struct {
	ExternalIDs []string `json:"externalIDs"`
	IsEveryone  bool     `json:"isEveryone"`
}

func (mentions messageMentions) joinedBy(added messageMentions) messageMentions {
	return messageMentions{
		ExternalIDs: append(slices.Clone(mentions.ExternalIDs), added.ExternalIDs...),
		IsEveryone:  mentions.IsEveryone || added.IsEveryone,
	}
}

type mentioningDraft struct {
	Text               string
	IsSignedByTheAgent bool
}

type mentioningMessage struct {
	Text     string
	Mentions *messageMentions
	Names    []string
}

type mentionedByHint map[string]messengerPerson

var everyoneInTheChannel = messengerPerson{Name: everyoneMentionName}

func mentionHintsIn(text string) []string {
	hints := []string{}
	for _, written := range writtenMention.FindAllStringSubmatch(text, -1) {
		hints = append(hints, written[1])
	}
	return uniqueTrimmedPlatformMessageHints(hints)
}

func (service Service) withMentionsResolved(ctx context.Context, request capabilities.ToolInvokeRequest, channelID string, draft mentioningDraft) (mentioningMessage, capabilities.ToolInvokeResponse, bool) {
	hints := mentionHintsIn(draft.Text)
	if len(hints) == 0 {
		return mentioningMessage{Text: draft.Text}, capabilities.ToolInvokeResponse{}, false
	}
	channel, response, isRefused := service.channelMentionedIn(ctx, request, channelID)
	if isRefused {
		return mentioningMessage{}, response, true
	}
	mentioned, response, isRefused := service.peopleMentioned(ctx, request, hints, draft)
	if isRefused {
		return mentioningMessage{}, response, true
	}
	people := mentioned.inOrderOf(hints)
	if absent := namesOutsideTheChannel(people, channel); len(absent) > 0 {
		return mentioningMessage{}, mentionRefusedResponse(request.ToolName, "mentioned_not_in_channel", fmt.Sprintf(
			"%s: not in #%s, so a mention there would not reach them. Nothing was sent; add people with channel_member_add first, or write the name without <@>", strings.Join(absent, ", "), channel.Name)), true
	}
	return mentioningMessage{
		Text:     mentioned.writtenInto(draft.Text),
		Mentions: mentionsOf(people),
		Names:    mentionNamesOf(people),
	}, capabilities.ToolInvokeResponse{}, false
}

func (mentioned mentionedByHint) personFor(hint string) messengerPerson {
	return mentioned[normalizedHintValue(hint)]
}

func (mentioned mentionedByHint) inOrderOf(hints []string) []messengerPerson {
	people := []messengerPerson{}
	for _, hint := range hints {
		if person := mentioned.personFor(hint); !slices.Contains(people, person) {
			people = append(people, person)
		}
	}
	return people
}

func (mentioned mentionedByHint) writtenInto(text string) string {
	return writtenMention.ReplaceAllStringFunc(text, func(written string) string {
		return "@" + mentioned.personFor(writtenMention.FindStringSubmatch(written)[1]).Name
	})
}

func mentionsOf(people []messengerPerson) *messageMentions {
	called := slices.DeleteFunc(slices.Clone(people), isEveryoneInTheChannel)
	return &messageMentions{ExternalIDs: memberPubkeys(called), IsEveryone: len(called) < len(people)}
}

func mentionNamesOf(people []messengerPerson) []string {
	names := make([]string, 0, len(people))
	for _, person := range people {
		names = append(names, "@"+person.Name)
	}
	return names
}

func isEveryoneInTheChannel(person messengerPerson) bool {
	return person == everyoneInTheChannel
}

func (service Service) channelMentionedIn(ctx context.Context, request capabilities.ToolInvokeRequest, channelID string) (requesterConversation, capabilities.ToolInvokeResponse, bool) {
	requesterPubkeyHex, errorValue := service.requesterKey(ctx, request.Context)
	if errorValue != nil {
		return requesterConversation{}, platformToolErrorResponse(request.ToolName, requesterNotAddressable(request.Context, errorValue)), true
	}
	conversations, errorValue := service.requesterConversations(ctx, requesterPubkeyHex)
	if errorValue != nil {
		return requesterConversation{}, platformToolErrorResponse(request.ToolName, platformToolFailureForError("mention_resolve", "platform_unavailable", errorValue)), true
	}
	if conversation, isTheirs := conversations.withID(channelID); isTheirs && conversation.Kind != "dm" {
		return conversation, capabilities.ToolInvokeResponse{}, false
	}
	return requesterConversation{}, mentionRefusedResponse(request.ToolName, "mention_outside_channel",
		"people are mentioned only in a channel the requester is in; a direct message already reaches the person it is sent to. Nothing was sent"), true
}

func (service Service) peopleMentioned(ctx context.Context, request capabilities.ToolInvokeRequest, hints []string, draft mentioningDraft) (mentionedByHint, capabilities.ToolInvokeResponse, bool) {
	agent, response, isRefused := service.directMessageCounterpart(ctx, request, "")
	if isRefused {
		return nil, response, true
	}
	directory, failure, isRefused := service.companyDirectory(ctx)
	if isRefused {
		return nil, platformDMErrorResponse(request.ToolName, failure), true
	}
	mentionable := append(directory, directoryPerson{MemberID: agentMentionHint, Name: agent.Name})
	mentioned := mentionedByHint{everyoneMentionHint: everyoneInTheChannel}
	for _, hint := range hints {
		if normalizedHintValue(hint) == everyoneMentionHint {
			continue
		}
		person, failure, isRefused := personNamedBy(hint, mentionable, request.Context.ResponseLanguage)
		if isRefused {
			return nil, platformDMErrorResponse(request.ToolName, failure), true
		}
		member, response, isRefused := service.memberMentioned(ctx, request, person, agent, draft)
		if isRefused {
			return nil, response, true
		}
		mentioned[normalizedHintValue(hint)] = member
	}
	return mentioned, capabilities.ToolInvokeResponse{}, false
}

func (service Service) memberMentioned(ctx context.Context, request capabilities.ToolInvokeRequest, person directoryPerson, agent messengerPerson, draft mentioningDraft) (messengerPerson, capabilities.ToolInvokeResponse, bool) {
	if person.MemberID != agentMentionHint {
		return service.messengerPersonOf(ctx, request, person)
	}
	response, isRefused := refusalToCallTheAgent(request, draft)
	return agent, response, isRefused
}

func refusalToCallTheAgent(request capabilities.ToolInvokeRequest, draft mentioningDraft) (capabilities.ToolInvokeResponse, bool) {
	if !isOrderedByTheRequesterDirectly(request.Context) {
		return mentionRefusedResponse(request.ToolName, "agent_calls_itself",
			"mentioning the agent calls it, and the agent does not call itself; do the work in this turn. Nothing was sent"), true
	}
	if draft.IsSignedByTheAgent {
		return mentionRefusedResponse(request.ToolName, "agent_calls_itself",
			"a message under the agent's own name does not call the agent; pass sender requester so that the person calls it. Nothing was sent"), true
	}
	return capabilities.ToolInvokeResponse{}, false
}

func namesOutsideTheChannel(mentioned []messengerPerson, channel requesterConversation) []string {
	absent := []string{}
	for _, person := range mentioned {
		isPresent := isEveryoneInTheChannel(person) || slices.ContainsFunc(channel.ParticipantExternalIDs, func(pubkeyHex string) bool {
			return strings.EqualFold(pubkeyHex, person.PubkeyHex)
		})
		if !isPresent {
			absent = append(absent, person.Name)
		}
	}
	return absent
}

func mentionRefusedResponse(toolName string, errorCode string, message string) capabilities.ToolInvokeResponse {
	return platformToolErrorResponse(toolName, platformToolStaticFailure(errorCode, "mention_resolve", message))
}
