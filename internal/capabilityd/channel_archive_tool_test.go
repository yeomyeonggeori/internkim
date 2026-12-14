package capabilityd

import (
	"context"
	"net/http"
	"strings"
	"testing"
)

func channelArchiveService(t *testing.T, admindSocket *standingIn) Service {
	t.Helper()
	return serviceReaching(t, map[gateBackend]*standingIn{
		chatdOverHTTP:       answeringPerCall(answeringChannelsAsTheRequester),
		blueclawOverHTTP:    answering(memberPolicyFor("person-1", "member@example.com")),
		admindOverHTTP:      answeringPerCall(answeringTheDirectory),
		admindOverTheSocket: admindSocket,
	})
}

func changesAskedOf(admindSocket *standingIn) []askedOfBackend {
	changes := []askedOfBackend{}
	for _, call := range admindSocket.asked {
		if call.Method == http.MethodPost {
			changes = append(changes, call)
		}
	}
	return changes
}

func TestAnArchiveIsAskedOfAdmindAgainstTheChannelTheHintNames(t *testing.T) {
	admindSocket := answeringPerCall(answeringTheChannelArchive)

	answered, errorValue := channelArchiveService(t, admindSocket).invokeChannelArchiveTool(context.Background(),
		channelToolCall(channelArchiveToolName, `{"channelHint":"#전사-공지"}`))

	if errorValue != nil || answered.IsError {
		t.Fatalf("expected the channel to be archived, got %+v %v", answered, errorValue)
	}
	changes := changesAskedOf(admindSocket)
	if len(changes) != 1 || changes[0].Path != channelArchiveAdmindPath || changes[0].Body != `{"action":"archive","channelID":"channel-1"}` {
		t.Fatalf("expected one archive of channel-1 asked of admind, got %+v", admindSocket.asked)
	}
}

func TestARestoreFindsTheChannelAmongTheArchivedOnes(t *testing.T) {
	admindSocket := answeringPerCall(answeringTheChannelArchive)

	answered, errorValue := channelArchiveService(t, admindSocket).invokeChannelArchiveTool(context.Background(),
		channelToolCall(channelRestoreToolName, `{"channelHint":"지난-행사"}`))

	if errorValue != nil || answered.IsError {
		t.Fatalf("expected the channel to be restored, got %+v %v", answered, errorValue)
	}
	changes := changesAskedOf(admindSocket)
	if len(changes) != 1 || changes[0].Body != `{"action":"restore","channelID":"channel-7"}` {
		t.Fatalf("expected one restore of channel-7 asked of admind, got %+v", admindSocket.asked)
	}
}

func TestALiveChannelIsNotOneToRestore(t *testing.T) {
	admindSocket := answeringPerCall(answeringTheChannelArchive)

	answered, _ := channelArchiveService(t, admindSocket).invokeChannelArchiveTool(context.Background(),
		channelToolCall(channelRestoreToolName, `{"channelHint":"channel-1"}`))

	if !answered.IsError || len(changesAskedOf(admindSocket)) != 0 {
		t.Fatalf("a channel that is not archived must not be restored, got %+v and %+v", answered, admindSocket.asked)
	}
}

func TestAnArchiveAdmindRefusesIsAFailureCarryingItsReason(t *testing.T) {
	admindSocket := answeringPerCall(func(request *http.Request) (int, string) {
		return http.StatusForbidden, "only an owner of the channel or a company administrator may archive, restore or delete it\n"
	})

	answered, _ := channelArchiveService(t, admindSocket).invokeChannelArchiveTool(context.Background(),
		channelToolCall(channelArchiveToolName, `{"channelHint":"전사-공지"}`))

	if !answered.IsError || !strings.Contains(answered.Message, "only an owner of the channel or a company administrator") {
		t.Fatalf("expected admind's refusal to reach the caller, got %+v", answered)
	}
}

func TestAnArchiveAdmindRefusesWithoutAReasonIsAFailureNamingTheStatus(t *testing.T) {
	admindSocket := answeringPerCall(func(request *http.Request) (int, string) {
		if request.Method == http.MethodPost {
			return http.StatusBadGateway, ""
		}
		return http.StatusOK, `{"channels":[]}`
	})

	answered, _ := channelArchiveService(t, admindSocket).invokeChannelArchiveTool(context.Background(),
		channelToolCall(channelArchiveToolName, `{"channelHint":"전사-공지"}`))

	if !answered.IsError || !strings.Contains(answered.Message, "status 502") {
		t.Fatalf("expected the empty refusal to name its status, got %+v", answered)
	}
}
