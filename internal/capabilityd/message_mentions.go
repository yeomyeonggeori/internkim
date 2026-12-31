package capabilityd

import (
	"context"
	"fmt"
	"slices"
	"strings"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

const agentMentionHint = "agent"

type messageMentions struct {
	ExternalIDs []string `json:"externalIDs"`
	IsEveryone  bool     `json:"isEveryone"`
}

type mentionsAsked struct {
	PersonHints        []string
	IsEveryone         bool
	IsSignedByTheAgent bool
}

func (asked mentionsAsked) isEmpty() bool {
	return len(asked.PersonHints) == 0 && !asked.IsEveryone
}

func (service Service) mentionsIn(ctx context.Context, request capabilities.ToolInvokeRequest, channelID string, asked mentionsAsked) (messageMentions, capabilities.ToolInvokeResponse, bool) {
	channel, response, isRefused := service.channelMentionedIn(ctx, request, channelID)
	if isRefused {
		return messageMentions{}, response, true
	}
	mentioned, response, isRefused := service.peopleMentioned(ctx, request, asked)
	if isRefused {
		return messageMentions{}, response, true
	}
	if absent := namesOutsideTheChannel(mentioned, channel); len(absent) > 0 {
		return messageMentions{}, mentionRefusedResponse(request.ToolName, "mentioned_not_in_channel", fmt.Sprintf(
			"%s: not in #%s, so a mention there would not reach them. Nothing was sent; add people with channel_member_add first, or leave them out", strings.Join(absent, ", "), channel.Name)), true
	}
	return messageMentions{ExternalIDs: memberPubkeys(mentioned), IsEveryone: asked.IsEveryone}, capabilities.ToolInvokeResponse{}, false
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
	for _, conversation := range conversations {
		if conversation.ID == channelID && conversation.Kind != "dm" {
			return conversation, capabilities.ToolInvokeResponse{}, false
		}
	}
	return requesterConversation{}, mentionRefusedResponse(request.ToolName, "mention_outside_channel",
		"people are mentioned only in a channel the requester is in; a direct message already reaches the person it is sent to. Nothing was sent"), true
}

func (service Service) requesterConversations(ctx context.Context, requesterPubkeyHex string) ([]requesterConversation, error) {
	var answered struct {
		Conversations []requesterConversation `json:"conversations"`
	}
	errorValue := service.askChatdAsTheRequester(ctx, "requester.conversations.list", requesterPubkeyHex, map[string]any{}, &answered)
	return answered.Conversations, errorValue
}

func (service Service) peopleMentioned(ctx context.Context, request capabilities.ToolInvokeRequest, asked mentionsAsked) ([]messengerPerson, capabilities.ToolInvokeResponse, bool) {
	if len(asked.PersonHints) == 0 {
		return nil, capabilities.ToolInvokeResponse{}, false
	}
	agent, response, isRefused := service.directMessageCounterpart(ctx, request, "")
	if isRefused {
		return nil, response, true
	}
	directory, failure, isRefused := service.companyDirectory(ctx)
	if isRefused {
		return nil, platformDMErrorResponse(request.ToolName, failure), true
	}
	named, failure, isRefused := peopleNamedBy(asked.PersonHints, append(directory, directoryPerson{MemberID: agentMentionHint, Name: agent.Name}), request.Context.ResponseLanguage)
	if isRefused {
		return nil, platformDMErrorResponse(request.ToolName, failure), true
	}
	mentioned := make([]messengerPerson, 0, len(named))
	for _, person := range named {
		member, response, isRefused := agent, capabilities.ToolInvokeResponse{}, false
		if person.MemberID == agentMentionHint {
			response, isRefused = refusalToCallTheAgent(request, asked)
		} else {
			member, response, isRefused = service.messengerPersonOf(ctx, request, person)
		}
		if isRefused {
			return nil, response, true
		}
		mentioned = append(mentioned, member)
	}
	return mentioned, capabilities.ToolInvokeResponse{}, false
}

func refusalToCallTheAgent(request capabilities.ToolInvokeRequest, asked mentionsAsked) (capabilities.ToolInvokeResponse, bool) {
	if !isOrderedByTheRequesterDirectly(request.Context) {
		return mentionRefusedResponse(request.ToolName, "agent_calls_itself",
			"mentioning the agent calls it, and the agent does not call itself; do the work in this turn. Nothing was sent"), true
	}
	if asked.IsSignedByTheAgent {
		return mentionRefusedResponse(request.ToolName, "agent_calls_itself",
			"a message under the agent's own name does not call the agent; pass sender requester so that the person calls it. Nothing was sent"), true
	}
	return capabilities.ToolInvokeResponse{}, false
}

func namesOutsideTheChannel(mentioned []messengerPerson, channel requesterConversation) []string {
	absent := []string{}
	for _, person := range mentioned {
		isPresent := slices.ContainsFunc(channel.ParticipantExternalIDs, func(pubkeyHex string) bool {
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
