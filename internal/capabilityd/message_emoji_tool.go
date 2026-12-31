package capabilityd

import (
	"context"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

const messageEmojiListToolName = "message_emoji_list"

type messageEmoji struct {
	Name string `json:"name"`
}

type messageEmojiListResult struct {
	Emoji []messageEmoji `json:"emoji"`
}

func (service Service) invokeMessageEmojiListTool(ctx context.Context, request capabilities.ToolInvokeRequest) (capabilities.ToolInvokeResponse, error) {
	if response, isDenied := service.authorizePlatformMessageTool(ctx, request); isDenied {
		return response, nil
	}
	requesterPubkeyHex, response, isRefused := service.requesterMessengerKey(ctx, request)
	if isRefused {
		return response, nil
	}
	answered := messageEmojiListResult{Emoji: []messageEmoji{}}
	if errorValue := service.askChatdAsTheRequester(ctx, "requester.emoji.list", requesterPubkeyHex, map[string]any{}, &answered); errorValue != nil {
		return platformToolErrorResponse(request.ToolName, platformToolFailureForError("message_emoji", "platform_unavailable", errorValue)), nil
	}
	return platformToolSuccessResponse(request.ToolName, "ok", answered)
}
