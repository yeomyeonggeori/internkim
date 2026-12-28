package admind

import (
	"bytes"
	"encoding/json"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"path"
	"slices"
	"strings"
	"testing"
)

const (
	blockingSenderEmail    = "sample@example.com"
	blockedRecipientEmail  = "colleague@example.com"
	memberBlocksRequestURL = companyDirectoryURLForTest + "/api/agent/member-blocks"
)

type memberBlocksAnswer struct {
	status int
	body   string
}

type directMessageUnderBlock struct {
	recorder      *httptest.ResponseRecorder
	chatdAsked    []string
	blocksAskedOf []string
	warnings      string
}

func directMessageWhileTheRecordAnswers(t *testing.T, blocks memberBlocksAnswer) directMessageUnderBlock {
	t.Helper()
	return askedWhileTheRecordAnswers(t, blocks, func(service *Service, recorder *httptest.ResponseRecorder) {
		body, _ := json.Marshal(map[string]string{"senderEmail": blockingSenderEmail, "recipientEmail": blockedRecipientEmail, "message": "안녕하세요"})
		service.handleDirectoryDirectMessage(recorder, httptest.NewRequest(http.MethodPost, "/admin/api/directory/direct-message", bytes.NewReader(body)))
	})
}

func askedWhileTheRecordAnswers(t *testing.T, blocks memberBlocksAnswer, ask func(*Service, *httptest.ResponseRecorder)) directMessageUnderBlock {
	t.Helper()
	outcome := directMessageUnderBlock{}
	chatd := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		outcome.chatdAsked = append(outcome.chatdAsked, path.Base(request.URL.Path))
		json.NewEncoder(writer).Encode(directoryDirectMessageResponse{ChannelID: "dm-uuid", MessageID: "event-1"})
	}))
	defer chatd.Close()
	service := buzzKeyTestService(t, blockingSenderEmail)
	members := `{"members":[` + memberJSONForTest(blockingSenderEmail) + `,` + memberJSONForTest(blockedRecipientEmail) + `]}`
	service.HTTPClient = &http.Client{Transport: roundTripFunc(func(request *http.Request) (*http.Response, error) {
		switch {
		case request.URL.Host == chatd.Listener.Addr().String():
			return http.DefaultTransport.RoundTrip(request)
		case isBlueclawPolicyGet(request):
			return jsonResponse(http.StatusOK, `{"people":[]}`, nil), nil
		case request.URL.String() == memberBlocksRequestURL:
			var asked struct {
				MemberID string `json:"memberID"`
			}
			json.NewDecoder(request.Body).Decode(&asked)
			outcome.blocksAskedOf = append(outcome.blocksAskedOf, asked.MemberID)
			return jsonResponse(blocks.status, blocks.body, nil), nil
		case isCompanyDirectoryRequest(request):
			return jsonResponse(http.StatusOK, members, nil), nil
		default:
			return jsonResponse(http.StatusNotFound, `{}`, nil), nil
		}
	})}
	service.Configuration.ChatdEndpoint = chatd.URL
	service.Configuration.ChatdPlatform = "buzz"

	var logged bytes.Buffer
	previous := slog.Default()
	slog.SetDefault(slog.New(slog.NewTextHandler(&logged, nil)))
	defer slog.SetDefault(previous)

	outcome.recorder = httptest.NewRecorder()
	ask(service, outcome.recorder)
	outcome.warnings = logged.String()
	return outcome
}

func TestADirectMessageBetweenABlockedPairIsRefusedAndNotSent(t *testing.T) {
	outcome := directMessageWhileTheRecordAnswers(t, memberBlocksAnswer{
		status: http.StatusOK,
		body:   `{"memberIDs":["` + memberIDForTest(blockedRecipientEmail) + `"]}`,
	})

	if outcome.recorder.Code != http.StatusForbidden {
		t.Fatalf("a message between a blocked pair answered %d, want 403: %s", outcome.recorder.Code, outcome.recorder.Body.String())
	}
	var refusal directMessageRefusal
	if errorValue := json.Unmarshal(outcome.recorder.Body.Bytes(), &refusal); errorValue != nil || refusal.Reason != BlockedDirectMessageReason {
		t.Fatalf("the refusal has to name its reason as %q, got %s", BlockedDirectMessageReason, outcome.recorder.Body.String())
	}
	if len(outcome.chatdAsked) != 0 {
		t.Fatalf("a refused message still reached chatd: %v", outcome.chatdAsked)
	}
	if len(outcome.blocksAskedOf) != 1 || outcome.blocksAskedOf[0] != memberIDForTest(blockingSenderEmail) {
		t.Fatalf("the record has to be asked for the sender's blocks, it was asked for %v", outcome.blocksAskedOf)
	}
}

func TestABlockedPairsKeyIsRefusedOnlyToAMessageBetweenThem(t *testing.T) {
	blocks := memberBlocksAnswer{status: http.StatusOK, body: `{"memberIDs":["` + memberIDForTest(blockedRecipientEmail) + `"]}`}
	for writingFrom, expectedStatus := range map[string]int{blockingSenderEmail: http.StatusForbidden, blockedRecipientEmail: http.StatusOK, "": http.StatusOK} {
		outcome := askedWhileTheRecordAnswers(t, blocks, func(service *Service, recorder *httptest.ResponseRecorder) {
			body, _ := json.Marshal(directoryBuzzKeyRequest{Email: blockedRecipientEmail, WritingFrom: writingFrom})
			service.handleDirectoryBuzzKey(recorder, httptest.NewRequest(http.MethodPost, "/admin/api/directory/buzz-key", bytes.NewReader(body)))
		})

		if outcome.recorder.Code != expectedStatus {
			t.Fatalf("a key asked for by %q answered %d, want %d: %s", writingFrom, outcome.recorder.Code, expectedStatus, outcome.recorder.Body.String())
		}
	}
}

func TestADirectMessageBetweenAnUnblockedPairIsSent(t *testing.T) {
	outcome := directMessageWhileTheRecordAnswers(t, memberBlocksAnswer{
		status: http.StatusOK,
		body:   `{"memberIDs":["member-somebody-else"]}`,
	})

	if outcome.recorder.Code != http.StatusOK {
		t.Fatalf("a message between an unblocked pair answered %d: %s", outcome.recorder.Code, outcome.recorder.Body.String())
	}
	if len(outcome.chatdAsked) != 1 || outcome.chatdAsked[0] != "dm.send" {
		t.Fatalf("the message has to go out through dm.send, chatd was asked %v", outcome.chatdAsked)
	}
}

func TestADirectMessageIsSentWithAWarningWhenTheRecordCannotSayWhoIsBlocked(t *testing.T) {
	outcome := directMessageWhileTheRecordAnswers(t, memberBlocksAnswer{status: http.StatusBadGateway, body: `{"error":"down"}`})

	if outcome.recorder.Code != http.StatusOK {
		t.Fatalf("a message whose block check failed answered %d: %s", outcome.recorder.Code, outcome.recorder.Body.String())
	}
	if len(outcome.chatdAsked) != 1 {
		t.Fatalf("the message has to be sent anyway, chatd was asked %v", outcome.chatdAsked)
	}
	if !strings.Contains(outcome.warnings, "level=WARN") || !strings.Contains(outcome.warnings, "without a block check") ||
		!strings.Contains(outcome.warnings, "senderEmail="+blockingSenderEmail) {
		t.Fatalf("the unchecked send has to be logged as a structured warning, logged %q", outcome.warnings)
	}
}

const (
	blockedRecipientMessengerKey = "b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0"
	conversationChannelID        = "channel-with-the-colleague"
)

type channelMessageUnderBlock struct {
	recorder   *httptest.ResponseRecorder
	chatdAsked []string
}

func channelMessageWhileTheChannelIs(t *testing.T, conversationKind string, blockedMemberIDs string) channelMessageUnderBlock {
	t.Helper()
	return channelMessageAmong(t, conversationKind, []string{"a0a0", blockedRecipientMessengerKey}, blockedMemberIDs)
}

func channelMessageAmong(t *testing.T, conversationKind string, participants []string, blockedMemberIDs string) channelMessageUnderBlock {
	t.Helper()
	outcome := channelMessageUnderBlock{}
	chatd := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		capability := path.Base(request.URL.Path)
		outcome.chatdAsked = append(outcome.chatdAsked, capability)
		if capability != "conversations.list" {
			json.NewEncoder(writer).Encode(map[string]string{"channelID": conversationChannelID})
			return
		}
		json.NewEncoder(writer).Encode(map[string]any{"conversations": []map[string]any{{
			"id":                     conversationChannelID,
			"kind":                   conversationKind,
			"participantExternalIDs": participants,
		}}})
	}))
	defer chatd.Close()
	service := buzzKeyTestService(t, blockingSenderEmail)
	recipient := `{"memberID":"` + memberIDForTest(blockedRecipientEmail) + `","email":"` + blockedRecipientEmail +
		`","role":"member","status":"active","isWorking":true,"canReadTheCompany":true,"messenger":{"buzz":"` + blockedRecipientMessengerKey + `"}}`
	members := `{"members":[` + memberJSONForTest(blockingSenderEmail) + `,` + recipient + `]}`
	service.HTTPClient = &http.Client{Transport: roundTripFunc(func(request *http.Request) (*http.Response, error) {
		switch {
		case request.URL.Host == chatd.Listener.Addr().String():
			return http.DefaultTransport.RoundTrip(request)
		case isBlueclawPolicyGet(request):
			return jsonResponse(http.StatusOK, `{"people":[]}`, nil), nil
		case request.URL.String() == memberBlocksRequestURL:
			return jsonResponse(http.StatusOK, `{"memberIDs":[`+blockedMemberIDs+`]}`, nil), nil
		case isCompanyDirectoryRequest(request):
			return jsonResponse(http.StatusOK, members, nil), nil
		default:
			return jsonResponse(http.StatusNotFound, `{}`, nil), nil
		}
	})}
	service.Configuration.ChatdEndpoint = chatd.URL
	service.Configuration.ChatdPlatform = "buzz"

	body, _ := json.Marshal(map[string]string{"message": "안녕하세요"})
	outcome.recorder = httptest.NewRecorder()
	service.sendAgentDirectMessage(outcome.recorder,
		httptest.NewRequest(http.MethodPost, "/agent/api/dm?channelId="+conversationChannelID, bytes.NewReader(body)),
		blockingSenderEmail, conversationChannelID)
	return outcome
}

func TestAMessageIntoADirectChannelWithABlockedColleagueIsRefusedAndNotSent(t *testing.T) {
	outcome := channelMessageWhileTheChannelIs(t, "dm", `"`+memberIDForTest(blockedRecipientEmail)+`"`)

	if outcome.recorder.Code != http.StatusForbidden {
		t.Fatalf("a channel message to a blocked colleague answered %d, want 403: %s", outcome.recorder.Code, outcome.recorder.Body.String())
	}
	var refusal directMessageRefusal
	if errorValue := json.Unmarshal(outcome.recorder.Body.Bytes(), &refusal); errorValue != nil || refusal.Reason != BlockedDirectMessageReason {
		t.Fatalf("the refusal has to name its reason as %q, got %s", BlockedDirectMessageReason, outcome.recorder.Body.String())
	}
	if slices.Contains(outcome.chatdAsked, "dm.send") {
		t.Fatalf("a refused channel message still reached chatd: %v", outcome.chatdAsked)
	}
}

func TestAMessageIntoAGroupChannelWithABlockedColleagueIsSent(t *testing.T) {
	outcome := channelMessageWhileTheChannelIs(t, "group", `"`+memberIDForTest(blockedRecipientEmail)+`"`)

	if outcome.recorder.Code != http.StatusOK || !slices.Contains(outcome.chatdAsked, "dm.send") {
		t.Fatalf("a block holds only between two people, a group message answered %d and chatd was asked %v",
			outcome.recorder.Code, outcome.chatdAsked)
	}
}

func TestAMessageIntoAChannelFromSomebodyWithNoBlocksIsSentWithoutListingConversations(t *testing.T) {
	outcome := channelMessageWhileTheChannelIs(t, "dm", "")

	if outcome.recorder.Code != http.StatusOK {
		t.Fatalf("a message from somebody who blocked nobody answered %d: %s", outcome.recorder.Code, outcome.recorder.Body.String())
	}
	if !slices.Equal(outcome.chatdAsked, []string{"dm.send"}) {
		t.Fatalf("nobody blocked means no conversation lookup, chatd was asked %v", outcome.chatdAsked)
	}
}

func TestAMessageIntoADirectChannelOfThreeHoldingABlockedPairIsSent(t *testing.T) {
	outcome := channelMessageAmong(t, "dm", []string{"a0a0", blockedRecipientMessengerKey, "c0c0"}, `"`+memberIDForTest(blockedRecipientEmail)+`"`)

	if outcome.recorder.Code != http.StatusOK || !slices.Contains(outcome.chatdAsked, "dm.send") {
		t.Fatalf("a block holds only in a conversation of exactly two, a three-person message answered %d and chatd was asked %v",
			outcome.recorder.Code, outcome.chatdAsked)
	}
}
