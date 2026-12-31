package capabilityd

import (
	"context"
	"net/http"
	"strings"
	"testing"
)

func TestADeletionReachesTheDoorOfTheChannelTheHintNames(t *testing.T) {
	for hint, isArchived := range map[string]bool{"전사-공지": false, "channel-1": false, "지난-행사": true, "channel-7": true} {
		admindSocket := answeringPerCall(answeringTheChannelArchive)
		service := channelArchiveService(t, admindSocket)
		chatd := answeringPerCall(answeringChannelsAsTheRequester)
		service.Configuration.ChatdEndpoint = servedOnLoopback(t, chatd.handler(t))

		answered, errorValue := service.invokeChannelTool(context.Background(), channelToolCall(channelDeleteToolName, `{"channelHint":"`+hint+`"}`))

		if errorValue != nil || answered.IsError || answered.Status != "deleted" {
			t.Fatalf("%s answered %+v %v", hint, answered, errorValue)
		}
		archivedDeletions := changesAskedOf(admindSocket)
		liveDeletions := askedOf(chatd, "requester.channel.delete")
		if isArchived && (len(liveDeletions) != 0 || len(archivedDeletions) != 1 || archivedDeletions[0].Body != `{"action":"delete","channelID":"channel-7"}`) {
			t.Fatalf("%s asked admind %+v and chatd %+v", hint, archivedDeletions, liveDeletions)
		}
		if !isArchived && (len(archivedDeletions) != 0 || len(liveDeletions) != 1) {
			t.Fatalf("%s asked admind %+v and chatd %+v", hint, archivedDeletions, liveDeletions)
		}
	}
}

func TestANameALiveAndAnArchivedChannelShareDeletesNeither(t *testing.T) {
	admindSocket := answeringPerCall(func(request *http.Request) (int, string) {
		return http.StatusOK, `{"channels":[{"id":"channel-7","name":"전사-공지"}]}`
	})

	answered, _ := channelArchiveService(t, admindSocket).invokeChannelTool(context.Background(), channelToolCall(channelDeleteToolName, `{"channelHint":"전사-공지"}`))

	if answered.ErrorCode != "interaction_required" || !strings.Contains(answered.Message, "#전사-공지 (archived) (channel-7)") || !strings.Contains(answered.Message, "#전사-공지 (channel-1)") {
		t.Fatalf("expected both channels to be named, got %+v", answered)
	}
	if len(changesAskedOf(admindSocket)) != 0 {
		t.Fatal("a channel was deleted")
	}
}

func TestADeletionOfAnArchivedChannelAdmindRefusesCarriesItsReason(t *testing.T) {
	admindSocket := answeringPerCall(func(request *http.Request) (int, string) {
		if request.Method == http.MethodGet {
			return answeringTheChannelArchive(request)
		}
		return http.StatusForbidden, "only an owner of the channel or a company administrator may archive, restore or delete it\n"
	})

	answered, _ := channelArchiveService(t, admindSocket).invokeChannelTool(context.Background(), channelToolCall(channelDeleteToolName, `{"channelHint":"지난-행사"}`))

	if !answered.IsError || !strings.Contains(answered.Message, "company administrator") {
		t.Fatalf("expected admind's refusal to reach the caller, got %+v", answered)
	}
}

func TestADeletionIsApprovedAgainstTheArchivedChannelByName(t *testing.T) {
	answered, errorValue := channelArchiveService(t, answeringPerCall(answeringTheChannelArchive)).resolveChannelChangeTarget(context.Background(),
		channelToolCall(channelDeleteToolName, `{"channelHint":"지난-행사"}`))
	if errorValue != nil {
		t.Fatal(errorValue)
	}

	if target := decodeResolvedApprovalTarget(t, answered); target.ID != "channel-7" || target.Title != "#지난-행사 (archived)" {
		t.Fatalf("expected the approval to name the archived channel, got %+v", target)
	}
}

func TestAnOwnerNewToTheChannelIsMutedThere(t *testing.T) {
	for answer, expectedAsks := range map[string]int{`{"newToChannel":true}`: 1, `{"newToChannel":false}`: 0} {
		chatd := answeringPerCall(func(request *http.Request) (int, string) {
			if strings.HasSuffix(request.URL.Path, "/requester.channel.owner.add") {
				return http.StatusOK, answer
			}
			return answeringChannelsAsTheRequester(request)
		})
		relay := answering(`{}`)
		service := channelService(t, chatd)
		service.Configuration.RelayBaseURL = servedOnLoopback(t, relay.handler(t))

		answered, _ := service.invokeChannelTool(context.Background(), channelToolCall(channelOwnerAddToolName, `{"channelHint":"전사-공지","personHint":"박예시"}`))

		if answered.IsError || len(relay.asked) != expectedAsks {
			t.Fatalf("%s answered %+v and asked the relay %+v", answer, answered, relay.asked)
		}
		if expectedAsks == 1 && (relay.asked[0].Path != relaySeatedOwnersPath || relay.asked[0].Body != `{"conversationID":"channel-1","externalID":"`+colleaguePubkeyHex+`"}`) {
			t.Fatalf("the relay was asked %+v", relay.asked)
		}
	}
}
