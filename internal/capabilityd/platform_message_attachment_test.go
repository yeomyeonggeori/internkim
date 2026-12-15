package capabilityd

import (
	"context"
	"strings"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

func TestPlatformMessageSendRefusesAFileTheRequesterMayNotRead(t *testing.T) {
	var asked []fileAskedOfTheRelay
	service := Service{Configuration: Configuration{
		ChatdEndpoint: "http://127.0.0.1:18090",
		ChatdPlatform: "buzz",
		RelayBaseURL:  aRelayHandingOverFiles(t, &asked),
	}}

	response, errorValue := service.invokePlatformMessageTool(context.Background(), capabilities.ToolInvokeRequest{
		ToolName: "message_send",
		Input: mustJSON(t, map[string]any{
			"targetType":  "channel",
			"channelID":   "channel-1",
			"message":     "hello",
			"attachments": []string{"/workspace/private/people/colleague/급여.xlsx"},
		}),
		Context: capabilities.ToolInvokeContext{
			RequesterEmail:          "member@example.com",
			RequesterPlatformUserID: "member-1",
			HoldID:                  "held-test",
		},
	})
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	if response.ErrorCode != "attachment_unavailable" || !strings.Contains(response.Content, "급여.xlsx") {
		t.Fatalf("expected the file the requester may not read to be refused by name, got %+v", response)
	}
	if len(asked) != 1 || asked[0].requester != "member@example.com" {
		t.Fatalf("the file is read as the person who asked, asked %+v", asked)
	}
}
