package capabilityd

import (
	"context"
	"net/http"
	"testing"
)

func markingService(t *testing.T, relay *standingIn) Service {
	t.Helper()
	reaches := reachingTheMessengerAsTheRequester()
	reaches[relayOverHTTP] = relay
	return serviceReaching(t, reaches)
}

func TestAReadIsMarkedByTheRelayAsTheRequester(t *testing.T) {
	for input, expected := range map[string]string{
		`{"channelName":"전사-공지"}`:   `{"requester":"member@example.com","conversationID":"channel-1"}`,
		`{"personHint":"박예시"}`:      `{"requester":"member@example.com","conversationID":"dm-1"}`,
		`{"conversationID":"dm-1"}`: `{"requester":"member@example.com","conversationID":"dm-1"}`,
		`{"messageID":"post-1"}`:    `{"requester":"member@example.com","conversationID":"channel-1","messageID":"post-1"}`,
	} {
		relay := answering(`{}`)

		answered, errorValue := markingService(t, relay).invokeConversationMarkTool(context.Background(), askedThroughTheAPI(conversationMarkToolName, input))

		if errorValue != nil || answered.IsError {
			t.Fatalf("%s: expected it marked, got %+v %v", input, answered, errorValue)
		}
		if len(relay.asked) != 1 || relay.asked[0].Path != relayRequestedReadPath || relay.asked[0].Body != expected {
			t.Errorf("%s: expected the relay asked for %s, got %+v", input, expected, relay.asked)
		}
	}
}

func TestAConversationTheRequesterIsNotInIsNotMarked(t *testing.T) {
	relay := answering(`{}`)

	answered, _ := markingService(t, relay).invokeConversationMarkTool(context.Background(),
		askedThroughTheAPI(conversationMarkToolName, `{"conversationID":"dm-of-two-others"}`))

	if !answered.IsError || answered.ErrorCode != conversationNotFoundCode || len(relay.asked) != 0 {
		t.Fatalf("expected a conversation of others refused, got %+v and %+v", answered, relay.asked)
	}
}

func TestAReadNamingTwoThingsOrNoneIsRefused(t *testing.T) {
	for _, input := range []string{`{}`, `{"channelName":"전사-공지","messageID":"post-1"}`} {
		relay := answering(`{}`)

		answered, _ := markingService(t, relay).invokeConversationMarkTool(context.Background(), askedThroughTheAPI(conversationMarkToolName, input))

		if !answered.IsError || answered.ErrorCode != "invalid_input" || len(relay.asked) != 0 {
			t.Errorf("expected %s refused as input, got %+v", input, answered)
		}
	}
}

func TestAReadTheRelayRefusesIsAFailureWithItsReason(t *testing.T) {
	relay := answeringPerCall(func(*http.Request) (int, string) {
		return http.StatusConflict, `{"error":"this member has connected no messenger account"}`
	})

	answered, _ := markingService(t, relay).invokeConversationMarkTool(context.Background(),
		askedThroughTheAPI(conversationMarkToolName, `{"channelName":"전사-공지"}`))

	if !answered.IsError || answered.Message != "the relay answered 409: this member has connected no messenger account" {
		t.Fatalf("expected the relay's reason, got %+v", answered)
	}
}
