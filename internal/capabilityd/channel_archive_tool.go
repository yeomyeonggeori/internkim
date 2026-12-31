package capabilityd

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

const (
	channelArchiveToolName = "channel_archive"
	channelRestoreToolName = "channel_restore"
)

const channelArchiveAdmindPath = "/agent/api/buzz-channel-archive"

const channelArchiveRefusalLimit = 512

type archivedChannelListed struct {
	ID             string `json:"id"`
	Name           string `json:"name"`
	Description    string `json:"description"`
	IsPrivate      bool   `json:"isPrivate"`
	IsMember       bool   `json:"isMember"`
	ArchivedByName string `json:"archivedByName"`
	ArchivedAt     string `json:"archivedAt"`
}

func (service Service) invokeChannelArchiveTool(ctx context.Context, request capabilities.ToolInvokeRequest) (capabilities.ToolInvokeResponse, error) {
	if response, isDenied := service.authorizePlatformMessageTool(ctx, request); isDenied {
		return response, nil
	}
	input, errorValue := decodeChannelToolInput(request.Input)
	if errorValue != nil {
		return platformToolErrorResponse(request.ToolName, platformToolStaticFailure("invalid_input", "input_decode", errorValue.Error())), nil
	}
	channel, response, isRefused := service.channelArchivedOrLive(ctx, request, input.ChannelHint)
	if isRefused {
		return response, nil
	}
	action, status := channelArchiveActionFor(request.ToolName)
	change, errorValue := json.Marshal(map[string]string{"channelID": channel.ChannelID, "action": action})
	if errorValue != nil {
		return channelChangeRefusedResponse(request.ToolName, errorValue), nil
	}
	if _, errorValue := service.askAdmindAboutChannelArchive(ctx, http.MethodPost, request.Context.RequesterEmail, change); errorValue != nil {
		return channelChangeRefusedResponse(request.ToolName, errorValue), nil
	}
	return platformToolSuccessResponse(request.ToolName, status, channelToolResult{ChannelID: channel.ChannelID, ChannelName: channel.Name})
}

func channelArchiveActionFor(toolName string) (string, string) {
	if toolName == channelRestoreToolName {
		return "restore", "restored"
	}
	return "archive", "archived"
}

func (service Service) channelArchivedOrLive(ctx context.Context, request capabilities.ToolInvokeRequest, channelHint string) (chatdChannel, capabilities.ToolInvokeResponse, bool) {
	if request.ToolName != channelRestoreToolName {
		requesterPubkeyHex, response, isRefused := service.requesterMessengerKey(ctx, request)
		if isRefused {
			return chatdChannel{}, response, true
		}
		return service.requesterChannel(ctx, request, requesterPubkeyHex, channelHint)
	}
	archived, errorValue := service.archivedChannels(ctx, request.Context.RequesterEmail)
	if errorValue != nil {
		return chatdChannel{}, platformToolErrorResponse(request.ToolName, platformToolFailureForError("channel_resolve", "platform_unavailable", errorValue)), true
	}
	resolution := resolveHint(channelHint, archived, nil)
	if resolution.Outcome == hintResolved {
		return resolution.Match, capabilities.ToolInvokeResponse{}, false
	}
	return chatdChannel{}, platformDMErrorResponse(request.ToolName, messageChannelQuestion(channelHint, resolution)), true
}

func (service Service) archivedChannels(ctx context.Context, requesterEmail string) ([]chatdChannel, error) {
	archived, errorValue := service.archivedChannelsListed(ctx, requesterEmail)
	channels := make([]chatdChannel, 0, len(archived))
	for _, listed := range archived {
		channels = append(channels, chatdChannel{ChannelID: listed.ID, Name: listed.Name})
	}
	return channels, errorValue
}

func (service Service) archivedChannelsShownTo(ctx context.Context, requesterEmail string) ([]listedChannel, error) {
	archived, errorValue := service.archivedChannelsListed(ctx, requesterEmail)
	channels := make([]listedChannel, 0, len(archived))
	for _, listed := range archived {
		channels = append(channels, listedChannel{
			ChannelID:      listed.ID,
			Name:           listed.Name,
			IsMember:       listed.IsMember,
			Visibility:     visibilityOf(listed.IsPrivate),
			Description:    listed.Description,
			ArchivedAt:     listed.ArchivedAt,
			ArchivedByName: listed.ArchivedByName,
		})
	}
	return channels, errorValue
}

func (service Service) archivedChannelsListed(ctx context.Context, requesterEmail string) ([]archivedChannelListed, error) {
	answer, errorValue := service.askAdmindAboutChannelArchive(ctx, http.MethodGet, requesterEmail, nil)
	if errorValue != nil {
		return nil, errorValue
	}
	var answered struct {
		Channels []archivedChannelListed `json:"channels"`
	}
	errorValue = json.Unmarshal(answer, &answered)
	return answered.Channels, errorValue
}

func (service Service) askAdmindAboutChannelArchive(ctx context.Context, method string, requesterEmail string, body []byte) ([]byte, error) {
	httpRequest, errorValue := http.NewRequestWithContext(ctx, method, admindRequesterURL(channelArchiveAdmindPath), bytes.NewReader(body))
	if errorValue != nil {
		return nil, errorValue
	}
	httpRequest.Header.Set("Content-Type", "application/json")
	response, errorValue := service.askAdmindAsTheRequester(httpRequest, requesterEmail)
	if errorValue != nil {
		return nil, errorValue
	}
	defer response.Body.Close()
	if response.StatusCode >= http.StatusMultipleChoices {
		refusal, _ := io.ReadAll(io.LimitReader(response.Body, channelArchiveRefusalLimit))
		if reason := strings.TrimSpace(string(refusal)); reason != "" {
			return nil, errors.New(reason)
		}
		return nil, fmt.Errorf("admind refused %s %s with status %d and gave no reason", method, channelArchiveAdmindPath, response.StatusCode)
	}
	return io.ReadAll(response.Body)
}
