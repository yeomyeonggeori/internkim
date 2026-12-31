package capabilityd

import (
	"context"
	"encoding/json"
	"net/http"
	"slices"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

const archivedChannelMark = " (archived)"

type channelToDelete struct {
	chatdChannel
	IsArchived bool
}

func (channel channelToDelete) title() string {
	if channel.IsArchived {
		return channelTitle(channel.chatdChannel) + archivedChannelMark
	}
	return channelTitle(channel.chatdChannel)
}

func (service Service) channelNamedForDeletion(ctx context.Context, request capabilities.ToolInvokeRequest, requesterPubkeyHex string, channelHint string) (channelToDelete, capabilities.ToolInvokeResponse, bool) {
	live, errorValue := service.requesterChannels(ctx, request.ToolName, requesterPubkeyHex)
	if errorValue != nil {
		return channelToDelete{}, platformToolErrorResponse(request.ToolName, platformToolFailureForError("channel_resolve", "platform_unavailable", errorValue)), true
	}
	archived, errorValue := service.archivedChannels(ctx, request.Context.RequesterEmail)
	if errorValue != nil {
		return channelToDelete{}, platformToolErrorResponse(request.ToolName, platformToolFailureForError("channel_resolve", "platform_unavailable", errorValue)), true
	}
	isArchived := func(channel chatdChannel) bool {
		return slices.ContainsFunc(archived, func(listed chatdChannel) bool { return listed.ChannelID == channel.ChannelID })
	}
	resolution := resolveHint(channelHint, append(live, archived...), nil)
	if resolution.Outcome == hintResolved {
		return channelToDelete{chatdChannel: resolution.Match, IsArchived: isArchived(resolution.Match)}, capabilities.ToolInvokeResponse{}, false
	}
	for position, candidate := range resolution.Candidates {
		if isArchived(candidate) {
			resolution.Candidates[position].Name += archivedChannelMark
		}
	}
	return channelToDelete{}, platformDMErrorResponse(request.ToolName, messageChannelQuestion(channelHint, resolution)), true
}

func (service Service) resolveChannelDeletionTarget(ctx context.Context, request capabilities.ToolInvokeRequest, requesterPubkeyHex string, channelHint string) capabilities.ToolInvokeResponse {
	channel, response, isRefused := service.channelNamedForDeletion(ctx, request, requesterPubkeyHex, channelHint)
	if isRefused {
		return response
	}
	return capabilityToolTargetResponse(request.ToolName, capabilities.ApprovalTarget{InputField: channelHintField, ID: channel.ChannelID, Title: channel.title()})
}

func (service Service) deleteChannel(ctx context.Context, request capabilities.ToolInvokeRequest, requesterPubkeyHex string, channelHint string) (capabilities.ToolInvokeResponse, error) {
	channel, response, isRefused := service.channelNamedForDeletion(ctx, request, requesterPubkeyHex, channelHint)
	if isRefused {
		return response, nil
	}
	if errorValue := service.deleteNamedChannel(ctx, request, requesterPubkeyHex, channel); errorValue != nil {
		return channelChangeRefusedResponse(request.ToolName, errorValue), nil
	}
	return platformToolSuccessResponse(request.ToolName, "deleted", channelToolResult{ChannelID: channel.ChannelID, ChannelName: channel.Name})
}

func (service Service) deleteNamedChannel(ctx context.Context, request capabilities.ToolInvokeRequest, requesterPubkeyHex string, channel channelToDelete) error {
	if !channel.IsArchived {
		return service.askChatdAsTheRequester(ctx, "requester.channel.delete", requesterPubkeyHex, map[string]any{"conversationID": channel.ChannelID}, nil)
	}
	change, errorValue := json.Marshal(map[string]string{"channelID": channel.ChannelID, "action": "delete"})
	if errorValue != nil {
		return errorValue
	}
	_, errorValue = service.askAdmindAboutChannelArchive(ctx, http.MethodPost, request.Context.RequesterEmail, change)
	return errorValue
}
