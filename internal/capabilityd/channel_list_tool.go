package capabilityd

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"sort"
	"strings"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

const channelListToolName = "channel_list"

const (
	channelListDefaultLimit = 50
	channelListMaximumLimit = 100
)

type channelListInput struct {
	Limit           int    `json:"limit"`
	Cursor          string `json:"cursor"`
	IncludeArchived bool   `json:"includeArchived"`
}

type channelListPosition struct {
	Name      string `json:"name"`
	ChannelID string `json:"channelID"`
}

type listedChannel struct {
	ChannelID      string `json:"channelID"`
	Name           string `json:"name"`
	IsMember       bool   `json:"isMember"`
	Visibility     string `json:"visibility,omitempty"`
	Description    string `json:"description,omitempty"`
	ArchivedAt     string `json:"archivedAt,omitempty"`
	ArchivedByName string `json:"archivedByName,omitempty"`
}

type channelListResult struct {
	Channels   []listedChannel `json:"channels"`
	TotalCount int             `json:"totalCount"`
	NextCursor string          `json:"nextCursor,omitempty"`
}

func (service Service) invokeChannelListTool(ctx context.Context, request capabilities.ToolInvokeRequest) (capabilities.ToolInvokeResponse, error) {
	if response, isDenied := service.authorizePlatformMessageTool(ctx, request); isDenied {
		return response, nil
	}
	input, after, errorValue := decodeChannelListInput(request.Input)
	if errorValue != nil {
		return platformToolErrorResponse(request.ToolName, platformToolStaticFailure("invalid_input", "input_decode", errorValue.Error())), nil
	}
	requesterPubkeyHex, response, isRefused := service.requesterMessengerKey(ctx, request)
	if isRefused {
		return response, nil
	}
	channels, errorValue := service.channelsTheRequesterSees(ctx, requesterPubkeyHex)
	if errorValue != nil {
		return platformToolErrorResponse(request.ToolName, platformToolFailureForError("channel_list", "platform_unavailable", errorValue)), nil
	}
	if input.IncludeArchived {
		archived, errorValue := service.archivedChannelsShownTo(ctx, request.Context.RequesterEmail)
		if errorValue != nil {
			return platformToolErrorResponse(request.ToolName, platformToolFailureForError("channel_list", "archived_channels_unavailable", errorValue)), nil
		}
		channels = inNameOrder(append(channels, archived...))
	}
	return platformToolSuccessResponse(request.ToolName, "ok", pageOfChannels(channels, after, input.Limit))
}

func (service Service) channelsTheRequesterSees(ctx context.Context, requesterPubkeyHex string) ([]listedChannel, error) {
	openChannels := service.openChannelsAsked(ctx, requesterPubkeyHex)
	joined := service.channelsTheRequesterIsIn(ctx, requesterPubkeyHex)
	open := <-openChannels
	if joined.errorValue != nil {
		return nil, joined.errorValue
	}
	if open.errorValue != nil {
		return nil, open.errorValue
	}
	return mergedChannels(joined.channels, open.channels), nil
}

type chatdChannelsAnswer struct {
	channels   []chatdChannel
	errorValue error
}

func (service Service) openChannelsAsked(ctx context.Context, requesterPubkeyHex string) <-chan chatdChannelsAnswer {
	openChannels := make(chan chatdChannelsAnswer, 1)
	go func() {
		openChannels <- service.openChannelsTheRequesterSees(ctx, requesterPubkeyHex)
	}()
	return openChannels
}

func (service Service) channelsTheRequesterIsIn(ctx context.Context, requesterPubkeyHex string) chatdChannelsAnswer {
	answered, errorValue := service.requesterConversations(ctx, requesterPubkeyHex)
	return chatdChannelsAnswer{channels: groupChannels(answered.Conversations), errorValue: errorValue}
}

func (service Service) openChannelsTheRequesterSees(ctx context.Context, requesterPubkeyHex string) chatdChannelsAnswer {
	var open struct {
		Channels []requesterConversation `json:"channels"`
	}
	errorValue := service.askChatdAsTheRequester(ctx, "requester.channels.open.list", requesterPubkeyHex, map[string]any{}, &open)
	return chatdChannelsAnswer{channels: groupChannels(open.Channels), errorValue: errorValue}
}

func mergedChannels(joined []chatdChannel, open []chatdChannel) []listedChannel {
	channels := []listedChannel{}
	isListed := map[string]bool{}
	for _, channel := range joined {
		channels = append(channels, listedChannelOf(channel, true))
		isListed[channel.ChannelID] = true
	}
	for _, channel := range open {
		if isListed[channel.ChannelID] {
			continue
		}
		channels = append(channels, listedChannelOf(channel, false))
		isListed[channel.ChannelID] = true
	}
	return inNameOrder(channels)
}

func listedChannelOf(channel chatdChannel, isMember bool) listedChannel {
	return listedChannel{
		ChannelID:   channel.ChannelID,
		Name:        channel.Name,
		IsMember:    isMember,
		Visibility:  channel.Visibility,
		Description: channel.Description,
	}
}

func inNameOrder(channels []listedChannel) []listedChannel {
	sort.Slice(channels, func(left, right int) bool {
		return channelListPositionOf(channels[left]).isBefore(channelListPositionOf(channels[right]))
	})
	return channels
}

func pageOfChannels(channels []listedChannel, after *channelListPosition, limit int) channelListResult {
	remaining := channels
	if after != nil {
		start := sort.Search(len(channels), func(index int) bool {
			return after.isBefore(channelListPositionOf(channels[index]))
		})
		remaining = channels[start:]
	}
	result := channelListResult{Channels: remaining, TotalCount: len(channels)}
	if len(remaining) > limit {
		result.Channels = remaining[:limit]
		result.NextCursor = encodeChannelListCursor(channelListPositionOf(remaining[limit-1]))
	}
	return result
}

func channelListPositionOf(channel listedChannel) channelListPosition {
	return channelListPosition{Name: channel.Name, ChannelID: channel.ChannelID}
}

func (position channelListPosition) isBefore(other channelListPosition) bool {
	if position.Name != other.Name {
		return position.Name < other.Name
	}
	return position.ChannelID < other.ChannelID
}

func encodeChannelListCursor(position channelListPosition) string {
	document, _ := json.Marshal(position)
	return base64.RawURLEncoding.EncodeToString(document)
}

func decodeChannelListCursor(cursor string) (*channelListPosition, error) {
	malformed := errors.New("cursor is not one a channel_list result gave; omit it to start from the first page")
	document, errorValue := base64.RawURLEncoding.DecodeString(cursor)
	if errorValue != nil {
		return nil, malformed
	}
	var position channelListPosition
	if json.Unmarshal(document, &position) != nil || position.ChannelID == "" {
		return nil, malformed
	}
	return &position, nil
}

func decodeChannelListInput(document json.RawMessage) (channelListInput, *channelListPosition, error) {
	input := channelListInput{}
	if len(bytes.TrimSpace(document)) > 0 {
		if errorValue := json.Unmarshal(document, &input); errorValue != nil {
			return channelListInput{}, nil, errorValue
		}
	}
	if input.Limit < 0 || input.Limit > channelListMaximumLimit {
		return channelListInput{}, nil, errors.New("limit must be between 1 and 100")
	}
	if input.Limit == 0 {
		input.Limit = channelListDefaultLimit
	}
	input.Cursor = strings.TrimSpace(input.Cursor)
	if input.Cursor == "" {
		return input, nil, nil
	}
	after, errorValue := decodeChannelListCursor(input.Cursor)
	return input, after, errorValue
}
