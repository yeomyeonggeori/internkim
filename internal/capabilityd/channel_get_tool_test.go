package capabilityd

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/agentname"
	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

func answeringAPrivateChannel(request *http.Request) (int, string) {
	switch {
	case strings.HasSuffix(request.URL.Path, "/requester.conversations.list"):
		return http.StatusOK, `{"agentExternalID":"` + theAgentsPubkeyHex + `","conversations":[{"id":"channel-finance","name":"재무","description":"재무팀 방","kind":"group","isPrivate":true,
			"participantExternalIDs":["` + requesterPubkeyHex + `","` + colleaguePubkeyHex + `","` + theAgentsPubkeyHex + `"],
			"roleOfExternalID":{"` + colleaguePubkeyHex + `":"owner","` + requesterPubkeyHex + `":"admin","` + theAgentsPubkeyHex + `":"bot"}}]}`
	case strings.HasSuffix(request.URL.Path, "/requester.channels.open.list"):
		return http.StatusOK, `{"channels":[{"id":"channel-open","name":"잡담","kind":"group","participantExternalIDs":["` + colleaguePubkeyHex + `"]}]}`
	}
	return http.StatusOK, `{}`
}

func getChannel(t *testing.T, record *standingIn, input string) capabilities.ToolInvokeResponse {
	t.Helper()
	service := serviceReaching(t, map[gateBackend]*standingIn{
		chatdOverHTTP:       answeringPerCall(answeringAPrivateChannel),
		blueclawOverHTTP:    answering(memberPolicyFor("person-1", "member@example.com")),
		admindOverHTTP:      answeringPerCall(answeringTheDirectoryWithMessengerAccounts),
		admindOverTheSocket: record,
	})
	answered, errorValue := service.invokeChannelGetTool(context.Background(), channelToolCall(channelGetToolName, input))
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	return answered
}

func TestAChannelNamesItsPeopleTheirRolesAndItsCircle(t *testing.T) {
	record := answering(`{"tool":"circle_list","result":{"circles":[{"id":"finance","name":"재무","channelID":"channel-finance"}]}}`)

	answered := getChannel(t, record, `{"channelHint":"재무"}`)

	var result channelGetResult
	if answered.IsError || json.Unmarshal(answered.Result, &result) != nil {
		t.Fatalf("expected a channel, got %+v", answered)
	}
	if result.OwnRole != "admin" || result.Visibility != channelPrivate || result.Description != "재무팀 방" {
		t.Fatalf("expected the requester's own role and what the channel is, got %+v", result)
	}
	if len(result.Members) != 3 || result.Members[0].PersonID != "person-2" || result.Members[0].Role != channelRoleOwner {
		t.Fatalf("expected the owner first, got %+v", result.Members)
	}
	if last := result.Members[2]; last.Name != agentname.Primary || last.Role != channelRoleMember {
		t.Fatalf("expected the agent named as a member, got %+v", last)
	}
	if result.Circle == nil || result.Circle.CircleID != "finance" {
		t.Fatalf("expected the circle whose channel this is, got %+v", result.Circle)
	}
}

func TestAnOpenChannelTheRequesterIsNotInDoesNotSayWhoIs(t *testing.T) {
	answered := getChannel(t, answering(`{}`), `{"channelHint":"잡담"}`)

	if answered.IsError || string(answered.Result) != `{"channelID":"channel-open","name":"잡담","visibility":"open","isMember":false}` {
		t.Fatalf("expected the channel without its people, got %+v %s", answered, answered.Result)
	}
}

func TestAPrivateChannelTheRequesterIsNotInIsNotFound(t *testing.T) {
	record := answering(`{}`)

	answered := getChannel(t, record, `{"channelHint":"channel-of-the-board"}`)

	if !answered.IsError || answered.ErrorCode != "channel_not_found" || len(record.asked) != 0 {
		t.Fatalf("expected it answered as no channel at all, got %+v", answered)
	}
}

func TestCirclesThatCannotBeReadAreNotAnsweredAsNoCircle(t *testing.T) {
	record := answeringPerCall(func(*http.Request) (int, string) {
		return http.StatusBadGateway, `{"error":"the plane did not answer"}`
	})

	answered := getChannel(t, record, `{"channelHint":"재무"}`)

	if !answered.IsError || !strings.Contains(answered.Message, "the plane did not answer") {
		t.Fatalf("expected the failure said, got %+v", answered)
	}
}
