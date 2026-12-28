package capabilityd

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/admind"
)

const (
	directMessageSenderForTest    = "sample@example.com"
	directMessageRecipientForTest = "colleague@example.com"
)

func directMessageSentWhileAdmindAnswers(t *testing.T, status int, body string) platformDMFailure {
	t.Helper()
	admindServer := httptest.NewServer(http.HandlerFunc(func(responseWriter http.ResponseWriter, request *http.Request) {
		if request.URL.Path != "/admin/api/directory/direct-message" {
			t.Fatalf("unexpected request %s %s", request.Method, request.URL.Path)
		}
		responseWriter.Header().Set("Content-Type", "application/json")
		responseWriter.WriteHeader(status)
		_, _ = responseWriter.Write([]byte(body))
	}))
	t.Cleanup(admindServer.Close)
	service := Service{Configuration: Configuration{AdmindBaseURL: admindServer.URL}}

	_, failure, hasFailure := service.sendChatdDirectMessageAsRequester(context.Background(),
		directoryDirectMessageRequest{SenderEmail: directMessageSenderForTest, RecipientEmail: directMessageRecipientForTest, Message: "안녕하세요"})
	if !hasFailure {
		t.Fatalf("a refused message was reported as sent")
	}
	return failure
}

func TestAMessageBetweenABlockedPairFailsAsRecipientBlocked(t *testing.T) {
	failure := directMessageSentWhileAdmindAnswers(t, http.StatusForbidden,
		`{"error":"this conversation does not take messages","reason":"blocked"}`)

	if failure.ErrorCode != "recipient_blocked" {
		t.Fatalf("a block has to reach the model as recipient_blocked, got %q: %s", failure.ErrorCode, failure.Message)
	}
	if !strings.Contains(failure.Message, directMessageSenderForTest) || !strings.Contains(failure.Message, directMessageRecipientForTest) {
		t.Fatalf("the failure has to name both people, got %q", failure.Message)
	}
	if failure.Retryable || failure.SafeRetry {
		t.Fatalf("a block is not something a retry gets past: %+v", failure)
	}
}

func TestASenderTheCompanyCannotSignForStillFailsAsSenderNotAddressable(t *testing.T) {
	failure := directMessageSentWhileAdmindAnswers(t, http.StatusConflict, "no active member has this address")

	if failure.ErrorCode != "sender_not_addressable" {
		t.Fatalf("a sender admind cannot sign for has to stay sender_not_addressable, got %q", failure.ErrorCode)
	}
}

func TestTheBlockedReasonMatchesWhatAdmindRefusesWith(t *testing.T) {
	if blockedDirectMessageReason != admind.BlockedDirectMessageReason {
		t.Fatalf("capabilityd reads %q as a block, admind refuses with %q", blockedDirectMessageReason, admind.BlockedDirectMessageReason)
	}
}
