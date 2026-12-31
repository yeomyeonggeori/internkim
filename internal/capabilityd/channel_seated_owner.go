package capabilityd

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"strings"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

const relaySeatedOwnersPath = "/seated-owners"

type seatedOwner struct {
	ConversationID string `json:"conversationID"`
	ExternalID     string `json:"externalID"`
}

func (service Service) addChannelOwner(ctx context.Context, request capabilities.ToolInvokeRequest, requesterPubkeyHex string, channel chatdChannel, personHint string) (capabilities.ToolInvokeResponse, error) {
	member, response, isRefused := service.messengerPersonNamed(ctx, request, personHint)
	if isRefused {
		return response, nil
	}
	var seated struct {
		IsNewToChannel bool `json:"newToChannel"`
	}
	fields := map[string]any{"conversationID": channel.ChannelID, "externalID": member.PubkeyHex}
	if errorValue := service.askChatdAsTheRequester(ctx, "requester.channel.owner.add", requesterPubkeyHex, fields, &seated); errorValue != nil {
		return channelChangeRefusedResponse(request.ToolName, errorValue), nil
	}
	if seated.IsNewToChannel {
		service.muteForTheSeatedOwner(ctx, seatedOwner{ConversationID: channel.ChannelID, ExternalID: member.PubkeyHex})
	}
	return platformToolSuccessResponse(request.ToolName, "updated", channelToolResult{ChannelID: channel.ChannelID, ChannelName: channel.Name})
}

func (service Service) muteForTheSeatedOwner(ctx context.Context, seated seatedOwner) {
	if errorValue := service.askTheRelayToMuteFor(ctx, seated); errorValue != nil {
		log.Printf("tool.channel_owner_add.seated_owner_not_muted: channelID=%s error=%v", seated.ConversationID, errorValue)
	}
}

func (service Service) askTheRelayToMuteFor(ctx context.Context, seated seatedOwner) error {
	document, errorValue := json.Marshal(seated)
	if errorValue != nil {
		return errorValue
	}
	address := strings.TrimRight(service.Configuration.WithDefaults().RelayBaseURL, "/") + relaySeatedOwnersPath
	request, errorValue := http.NewRequestWithContext(ctx, http.MethodPost, address, bytes.NewReader(document))
	if errorValue != nil {
		return errorValue
	}
	request.Header.Set("Content-Type", "application/json")
	response, errorValue := service.httpClient().Do(request)
	if errorValue != nil {
		return errorValue
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return fmt.Errorf("the relay answered %s", response.Status)
	}
	return nil
}
