package capabilityd

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"slices"
	"sort"
	"strings"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

const (
	channelGetToolName = "channel_get"
	circleListToolName = "circle_list"
)

const (
	channelRoleOwner  = "owner"
	channelRoleAdmin  = "admin"
	channelRoleMember = "member"
)

type channelMemberShown struct {
	messengerPersonShown
	Role string `json:"role"`
}

type channelCircleShown struct {
	CircleID string `json:"circleID"`
	Name     string `json:"name,omitempty"`
}

type channelGetResult struct {
	ChannelID   string               `json:"channelID"`
	Name        string               `json:"name"`
	Description string               `json:"description,omitempty"`
	Visibility  string               `json:"visibility"`
	IsMember    bool                 `json:"isMember"`
	OwnRole     string               `json:"ownRole,omitempty"`
	Members     []channelMemberShown `json:"members,omitempty"`
	Circle      *channelCircleShown  `json:"circle,omitempty"`
}

func (service Service) invokeChannelGetTool(ctx context.Context, request capabilities.ToolInvokeRequest) (capabilities.ToolInvokeResponse, error) {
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
	directory := service.directoryAsked(ctx)
	openChannels := service.openChannelsAsked(ctx, requesterPubkeyHex)
	joined, errorValue := service.requesterConversations(ctx, requesterPubkeyHex)
	open := <-openChannels
	if errorValue = errors.Join(errorValue, open.errorValue); errorValue != nil {
		return platformToolErrorResponse(request.ToolName, platformToolFailureForError("channel_get", "platform_unavailable", errorValue)), nil
	}
	resolution := resolveHint(input.ChannelHint, eachChannelOnce(groupChannels(joined.Conversations), open.channels), nil)
	if resolution.Outcome != hintResolved {
		return platformDMErrorResponse(request.ToolName, messageChannelQuestion(input.ChannelHint, resolution)), nil
	}
	conversation, isMember := joined.withID(resolution.Match.ChannelID)
	result := channelGetResultOf(resolution.Match, isMember)
	if !isMember {
		return platformToolSuccessResponse(request.ToolName, "ok", result)
	}
	result.OwnRole = channelRoleShown(roleOf(conversation, requesterPubkeyHex))
	result.Members = channelMembersShown(service.namesOnceAnswered(directory, joined.AgentExternalID, request), conversation)
	if result.Circle, errorValue = service.circleWhoseChannelIs(ctx, request, result); errorValue != nil {
		return platformToolErrorResponse(request.ToolName, platformToolFailureForError("channel_get", "circle_unavailable", errorValue)), nil
	}
	return platformToolSuccessResponse(request.ToolName, "ok", result)
}

func eachChannelOnce(joined []chatdChannel, open []chatdChannel) []chatdChannel {
	channels := slices.Clone(joined)
	for _, channel := range open {
		isListed := slices.ContainsFunc(joined, func(listed chatdChannel) bool { return listed.ChannelID == channel.ChannelID })
		if !isListed {
			channels = append(channels, channel)
		}
	}
	return channels
}

func channelGetResultOf(channel chatdChannel, isMember bool) channelGetResult {
	return channelGetResult{
		ChannelID:   channel.ChannelID,
		Name:        channel.Name,
		Description: channel.Description,
		Visibility:  channel.Visibility,
		IsMember:    isMember,
	}
}

func roleOf(conversation requesterConversation, account string) string {
	for externalID, role := range conversation.RoleOfExternalID {
		if strings.EqualFold(externalID, account) {
			return role
		}
	}
	return channelRoleMember
}

func channelRoleShown(role string) string {
	switch role {
	case channelRoleOwner, channelRoleAdmin:
		return role
	}
	return channelRoleMember
}

func channelMembersShown(names messengerNames, conversation requesterConversation) []channelMemberShown {
	members := make([]channelMemberShown, 0, len(conversation.ParticipantExternalIDs))
	for _, account := range conversation.ParticipantExternalIDs {
		members = append(members, channelMemberShown{
			messengerPersonShown: names.shown(account),
			Role:                 channelRoleShown(roleOf(conversation, account)),
		})
	}
	rankOf := map[string]int{channelRoleOwner: 0, channelRoleAdmin: 1, channelRoleMember: 2}
	sort.SliceStable(members, func(left, right int) bool {
		if members[left].Role != members[right].Role {
			return rankOf[members[left].Role] < rankOf[members[right].Role]
		}
		return members[left].Name < members[right].Name
	})
	return members
}

func (service Service) circleWhoseChannelIs(ctx context.Context, request capabilities.ToolInvokeRequest, channel channelGetResult) (*channelCircleShown, error) {
	if channel.Visibility != channelPrivate {
		return nil, nil
	}
	answer, status, errorValue := service.askTheRecord(ctx, circleListToolName, "invoke", requestOfTool(request, circleListToolName, json.RawMessage("{}")))
	if errorValue != nil {
		return nil, errorValue
	}
	if status >= http.StatusBadRequest {
		return nil, errors.New("the company's circles could not be read: " + recordToolFailure(circleListToolName, status, answer).Message)
	}
	var listed struct {
		Result struct {
			Circles []struct {
				ID        string `json:"id"`
				Name      string `json:"name"`
				ChannelID string `json:"channelID"`
			} `json:"circles"`
		} `json:"result"`
	}
	if errorValue := json.Unmarshal(answer, &listed); errorValue != nil {
		return nil, errorValue
	}
	for _, circle := range listed.Result.Circles {
		if circle.ChannelID == channel.ChannelID {
			return &channelCircleShown{CircleID: circle.ID, Name: circle.Name}, nil
		}
	}
	return nil, nil
}
