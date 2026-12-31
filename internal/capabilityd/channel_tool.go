package capabilityd

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

const (
	channelAddToolName          = "channel_add"
	channelJoinToolName         = "channel_join"
	channelLeaveToolName        = "channel_leave"
	channelUpdateToolName       = "channel_update"
	channelDeleteToolName       = "channel_delete"
	channelMemberAddToolName    = "channel_member_add"
	channelMemberDeleteToolName = "channel_member_delete"
	channelOwnerAddToolName     = "channel_owner_add"
	channelOwnerUpdateToolName  = "channel_owner_update"
)

const channelHintField = "channelHint"

type channelToolInput struct {
	ChannelHint string   `json:"channelHint"`
	Name        string   `json:"name"`
	Description string   `json:"description"`
	Visibility  string   `json:"visibility"`
	PersonHint  string   `json:"personHint"`
	PersonHints []string `json:"personHints"`
}

type channelToolResult struct {
	ChannelID      string        `json:"channelID"`
	ChannelName    string        `json:"channelName"`
	NotAddedPeople []personShown `json:"notAddedPeople,omitempty"`
}

type requesterConversation struct {
	ID                     string   `json:"id"`
	Name                   string   `json:"name"`
	Kind                   string   `json:"kind"`
	IsHidden               bool     `json:"isHidden"`
	ParticipantExternalIDs []string `json:"participantExternalIDs"`
	LastMessageAt          string   `json:"lastMessageAt"`
	IsWithTheAgent         bool     `json:"isWithTheAgent"`
}

type messengerPerson struct {
	PersonID  string
	Name      string
	PubkeyHex string
}

// Every change is made by chatd as the person who asked, through the same
// person capability their messenger screen calls, so who may change a channel
// is decided once, where the screen's answer is decided.
func (service Service) invokeChannelTool(ctx context.Context, request capabilities.ToolInvokeRequest) (capabilities.ToolInvokeResponse, error) {
	if response, isDenied := service.authorizePlatformMessageTool(ctx, request); isDenied {
		return response, nil
	}
	input, errorValue := decodeChannelToolInput(request.Input)
	if errorValue != nil {
		return platformToolErrorResponse(request.ToolName, platformToolStaticFailure("invalid_input", "input_decode", errorValue.Error())), nil
	}
	requesterPubkeyHex, response, isRefused := service.requesterMessengerKey(ctx, request)
	if isRefused {
		return response, nil
	}
	if request.ToolName == channelAddToolName {
		return service.addChannel(ctx, request, requesterPubkeyHex, input)
	}
	if request.ToolName == channelDeleteToolName {
		return service.deleteChannel(ctx, request, requesterPubkeyHex, input.ChannelHint)
	}
	channel, response, isRefused := service.requesterChannel(ctx, request, requesterPubkeyHex, input.ChannelHint)
	if isRefused {
		return response, nil
	}
	return service.changeChannel(ctx, request, requesterPubkeyHex, channel, input)
}

func (service Service) addChannel(ctx context.Context, request capabilities.ToolInvokeRequest, requesterPubkeyHex string, input channelToolInput) (capabilities.ToolInvokeResponse, error) {
	members, response, isRefused := service.messengerPeople(ctx, request, input.PersonHints)
	if isRefused {
		return response, nil
	}
	var created struct {
		ID                   string   `json:"id"`
		Name                 string   `json:"name"`
		UninvitedExternalIDs []string `json:"uninvitedExternalIDs"`
	}
	fields := map[string]any{
		"name":              input.Name,
		"description":       input.Description,
		"visibility":        input.Visibility,
		"memberExternalIDs": memberPubkeys(members),
	}
	if errorValue := service.askChatdAsTheRequester(ctx, "requester.channel.create", requesterPubkeyHex, fields, &created); errorValue != nil {
		return channelChangeRefusedResponse(request.ToolName, errorValue), nil
	}
	service.seatAdministratorsInCreatedChannel(ctx, request.Context.RequesterEmail, created.ID)
	return platformToolSuccessResponse(request.ToolName, "created", channelToolResult{
		ChannelID:      created.ID,
		ChannelName:    created.Name,
		NotAddedPeople: peopleWithPubkeys(members, created.UninvitedExternalIDs),
	})
}

func (service Service) changeChannel(ctx context.Context, request capabilities.ToolInvokeRequest, requesterPubkeyHex string, channel chatdChannel, input channelToolInput) (capabilities.ToolInvokeResponse, error) {
	result := channelToolResult{ChannelID: channel.ChannelID, ChannelName: channel.Name}
	fields := map[string]any{"conversationID": channel.ChannelID}
	capability, status := channelCapabilityFor(request.ToolName)
	switch request.ToolName {
	case channelMemberAddToolName:
		members, response, isRefused := service.messengerPeople(ctx, request, input.PersonHints)
		if isRefused {
			return response, nil
		}
		fields["memberExternalIDs"] = memberPubkeys(members)
		var added struct {
			UninvitedExternalIDs []string `json:"uninvitedExternalIDs"`
		}
		if errorValue := service.askChatdAsTheRequester(ctx, capability, requesterPubkeyHex, fields, &added); errorValue != nil {
			return channelChangeRefusedResponse(request.ToolName, errorValue), nil
		}
		result.NotAddedPeople = peopleWithPubkeys(members, added.UninvitedExternalIDs)
		return platformToolSuccessResponse(request.ToolName, status, result)
	case channelUpdateToolName:
		return service.updateChannel(ctx, request, requesterPubkeyHex, capability, result, fields, input)
	case channelOwnerAddToolName:
		return service.addChannelOwner(ctx, request, requesterPubkeyHex, channel, input.PersonHint)
	case channelMemberDeleteToolName, channelOwnerUpdateToolName:
		member, response, isRefused := service.messengerPersonNamed(ctx, request, input.PersonHint)
		if isRefused {
			return response, nil
		}
		fields["externalID"] = member.PubkeyHex
	}
	if errorValue := service.askChatdAsTheRequester(ctx, capability, requesterPubkeyHex, fields, nil); errorValue != nil {
		return channelChangeRefusedResponse(request.ToolName, errorValue), nil
	}
	return platformToolSuccessResponse(request.ToolName, status, result)
}

func (service Service) updateChannel(ctx context.Context, request capabilities.ToolInvokeRequest, requesterPubkeyHex string, capability string, result channelToolResult, fields map[string]any, input channelToolInput) (capabilities.ToolInvokeResponse, error) {
	if input.Name != "" {
		fields["name"] = input.Name
	}
	if input.Visibility != "" {
		fields["visibility"] = input.Visibility
	}
	var changed struct {
		Name string `json:"name"`
	}
	if errorValue := service.askChatdAsTheRequester(ctx, capability, requesterPubkeyHex, fields, &changed); errorValue != nil {
		return channelChangeRefusedResponse(request.ToolName, errorValue), nil
	}
	if changed.Name != "" {
		result.ChannelName = changed.Name
	}
	return platformToolSuccessResponse(request.ToolName, "updated", result)
}

func channelCapabilityFor(toolName string) (string, string) {
	switch toolName {
	case channelJoinToolName:
		return "requester.channel.join", "joined"
	case channelLeaveToolName:
		return "requester.channel.leave", "left"
	case channelUpdateToolName:
		return "requester.channel.change", "updated"
	case channelMemberAddToolName:
		return "requester.channel.members.add", "updated"
	case channelMemberDeleteToolName:
		return "requester.channel.member.remove", "updated"
	default:
		return "requester.channel.owner.set", "updated"
	}
}

// A channel somebody is in is found among their own conversations; one they
// are joining is found among the open channels they may join. Either way the
// hint climbs the same ladder as every other named thing.
func (service Service) requesterChannel(ctx context.Context, request capabilities.ToolInvokeRequest, requesterPubkeyHex string, channelHint string) (chatdChannel, capabilities.ToolInvokeResponse, bool) {
	channels, errorValue := service.requesterChannels(ctx, request.ToolName, requesterPubkeyHex)
	if errorValue != nil {
		return chatdChannel{}, platformToolErrorResponse(request.ToolName, platformToolFailureForError("channel_resolve", "platform_unavailable", errorValue)), true
	}
	resolution := resolveHint(channelHint, channels, nil)
	if resolution.Outcome == hintResolved {
		return resolution.Match, capabilities.ToolInvokeResponse{}, false
	}
	return chatdChannel{}, platformDMErrorResponse(request.ToolName, messageChannelQuestion(channelHint, resolution)), true
}

func (service Service) requesterChannels(ctx context.Context, toolName string, requesterPubkeyHex string) ([]chatdChannel, error) {
	if toolName == channelJoinToolName {
		var answered struct {
			Channels []requesterConversation `json:"channels"`
		}
		errorValue := service.askChatdAsTheRequester(ctx, "requester.channels.open.list", requesterPubkeyHex, map[string]any{}, &answered)
		return groupChannels(answered.Channels), errorValue
	}
	var answered struct {
		Conversations []requesterConversation `json:"conversations"`
	}
	errorValue := service.askChatdAsTheRequester(ctx, "requester.conversations.list", requesterPubkeyHex, map[string]any{}, &answered)
	return groupChannels(answered.Conversations), errorValue
}

func groupChannels(conversations []requesterConversation) []chatdChannel {
	channels := []chatdChannel{}
	for _, conversation := range conversations {
		if conversation.Kind == "dm" {
			continue
		}
		channels = append(channels, chatdChannel{ChannelID: conversation.ID, Name: conversation.Name})
	}
	return channels
}

func (service Service) messengerPersonNamed(ctx context.Context, request capabilities.ToolInvokeRequest, personHint string) (messengerPerson, capabilities.ToolInvokeResponse, bool) {
	person, failure, isRefused := service.resolvePersonHint(ctx, personHint, request.Context.ResponseLanguage)
	if isRefused {
		return messengerPerson{}, platformDMErrorResponse(request.ToolName, failure), true
	}
	return service.messengerPersonOf(ctx, request, person)
}

func (service Service) messengerPeople(ctx context.Context, request capabilities.ToolInvokeRequest, personHints []string) ([]messengerPerson, capabilities.ToolInvokeResponse, bool) {
	people, failure, isRefused := service.resolvePersonHints(ctx, personHints, request.Context.ResponseLanguage)
	if isRefused {
		return nil, platformDMErrorResponse(request.ToolName, failure), true
	}
	members := make([]messengerPerson, 0, len(people))
	for _, person := range people {
		member, response, isRefused := service.messengerPersonOf(ctx, request, person)
		if isRefused {
			return nil, response, true
		}
		members = append(members, member)
	}
	return members, capabilities.ToolInvokeResponse{}, false
}

func (service Service) messengerPersonOf(ctx context.Context, request capabilities.ToolInvokeRequest, person directoryPerson) (messengerPerson, capabilities.ToolInvokeResponse, bool) {
	pubkeyHex, errorValue := service.directoryBuzzKey(ctx, person.Email)
	if errorValue != nil {
		return messengerPerson{}, platformDMErrorResponse(request.ToolName, platformDMUnavailableFailure(errorValue)), true
	}
	shown := shownPerson(person, request.Context.ResponseLanguage)
	return messengerPerson{PersonID: shown.PersonID, Name: shown.Name, PubkeyHex: pubkeyHex}, capabilities.ToolInvokeResponse{}, false
}

func (service Service) requesterMessengerKey(ctx context.Context, request capabilities.ToolInvokeRequest) (string, capabilities.ToolInvokeResponse, bool) {
	pubkeyHex, errorValue := service.directoryBuzzKey(ctx, request.Context.RequesterEmail)
	if errorValue != nil {
		return "", platformToolErrorResponse(request.ToolName, platformToolStaticFailure("requester_not_addressable", "requester_resolve",
			"this was to be done as "+request.Context.RequesterEmail+" and could not: "+errorValue.Error())), true
	}
	return pubkeyHex, capabilities.ToolInvokeResponse{}, false
}

func (service Service) askChatdAsTheRequester(ctx context.Context, capability string, requesterPubkeyHex string, fields map[string]any, response any) error {
	fields["requesterPubkeyHex"] = requesterPubkeyHex
	return service.chatdRequest(ctx, capability, fields, response)
}

func channelChangeRefusedResponse(toolName string, errorValue error) capabilities.ToolInvokeResponse {
	errorCode := "channel_change_refused"
	var refusal chatdRefusal
	if errors.As(errorValue, &refusal) && refusal.Reason != "" {
		errorCode = strings.ReplaceAll(refusal.Reason, "-", "_")
	}
	return platformToolErrorResponse(toolName, platformToolFailureForError("channel_change", errorCode, errorValue))
}

func memberPubkeys(members []messengerPerson) []string {
	pubkeys := make([]string, 0, len(members))
	for _, member := range members {
		pubkeys = append(pubkeys, member.PubkeyHex)
	}
	return pubkeys
}

func peopleWithPubkeys(members []messengerPerson, pubkeys []string) []personShown {
	people := []personShown{}
	for _, member := range members {
		for _, pubkeyHex := range pubkeys {
			if strings.EqualFold(member.PubkeyHex, pubkeyHex) {
				people = append(people, personShown{PersonID: member.PersonID, Name: member.Name})
			}
		}
	}
	return people
}

func decodeChannelToolInput(document json.RawMessage) (channelToolInput, error) {
	var input channelToolInput
	if len(bytes.TrimSpace(document)) > 0 {
		if errorValue := json.Unmarshal(document, &input); errorValue != nil {
			return channelToolInput{}, errorValue
		}
	}
	input.ChannelHint = strings.TrimSpace(input.ChannelHint)
	input.Name = strings.TrimSpace(input.Name)
	input.Description = strings.TrimSpace(input.Description)
	input.Visibility = strings.TrimSpace(input.Visibility)
	input.PersonHint = strings.TrimSpace(input.PersonHint)
	input.PersonHints = uniqueTrimmedPlatformMessageHints(input.PersonHints)
	return input, nil
}

// Deleting a channel and handing it over are approved against the channel the
// hint resolves to, so the question names it rather than echoing the hint.
func (service Service) resolveChannelChangeTarget(ctx context.Context, request capabilities.ToolInvokeRequest) (capabilities.ToolInvokeResponse, error) {
	input, errorValue := decodeChannelToolInput(request.Input)
	if errorValue != nil {
		return capabilityToolWithoutTargetResponse(request.ToolName), nil
	}
	requesterPubkeyHex, errorValue := service.directoryBuzzKey(ctx, request.Context.RequesterEmail)
	if errorValue != nil {
		return capabilityToolWithoutTargetResponse(request.ToolName), nil
	}
	if request.ToolName == channelDeleteToolName {
		return service.resolveChannelDeletionTarget(ctx, request, requesterPubkeyHex, input.ChannelHint), nil
	}
	channel, response, isRefused := service.requesterChannel(ctx, request, requesterPubkeyHex, input.ChannelHint)
	if isRefused {
		return response, nil
	}
	title := channelTitle(channel)
	if input.PersonHint != "" {
		person, failure, isRefused := service.resolvePersonHint(ctx, input.PersonHint, request.Context.ResponseLanguage)
		if isRefused {
			return platformDMErrorResponse(request.ToolName, failure), nil
		}
		title = fmt.Sprintf("%s → %s", title, shownPerson(person, request.Context.ResponseLanguage).Name)
	}
	return capabilityToolTargetResponse(request.ToolName, capabilities.ApprovalTarget{
		InputField: channelHintField,
		ID:         channel.ChannelID,
		Title:      title,
	}), nil
}
