package capabilityd

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

func aCallToApprove(toolContext capabilities.ToolInvokeContext) capabilities.ToolInvokeRequest {
	return capabilities.ToolInvokeRequest{
		ToolName: "message_send",
		Input:    json.RawMessage(`{"targetType":"directMessage","personHint":"박예시","message":"확인 부탁드립니다"}`),
		Context:  toolContext,
	}
}

func refusalOf(t *testing.T, service Service, request capabilities.ToolInvokeRequest) (capabilities.ToolInvokeRequest, capabilities.ToolInvokeResponse, bool) {
	t.Helper()
	return service.requestWithItsEvidence(context.Background(), request, descriptorForCapabilityToolTest(t, request.ToolName))
}

func admindRedeemingDirectCalls(status int, answer string, redemptions *[]capabilities.DirectCallRedemption) Service {
	return Service{HTTPClient: &http.Client{Transport: roundTripFunc(func(request *http.Request) (*http.Response, error) {
		var redemption capabilities.DirectCallRedemption
		body, _ := io.ReadAll(request.Body)
		_ = json.Unmarshal(body, &redemption)
		*redemptions = append(*redemptions, redemption)
		return &http.Response{StatusCode: status, Body: io.NopCloser(strings.NewReader(answer)), Header: http.Header{"Content-Type": {"application/json"}}}, nil
	})}}
}

func TestADirectCallRunsOnTheRecordAdmindRedeemsAndSaysWhoOrderedIt(t *testing.T) {
	for _, orderedBy := range []string{capabilities.OrderedByRequester, capabilities.OrderedByCompany} {
		redemptions := []capabilities.DirectCallRedemption{}
		service := admindRedeemingDirectCalls(http.StatusOK, `{"orderedBy":"`+orderedBy+`"}`, &redemptions)
		request := aCallToApprove(capabilities.ToolInvokeContext{RequesterPersonID: "person-sample", DirectCallID: "call-1"})

		evidenced, response, isRefused := refusalOf(t, service, request)

		if isRefused {
			t.Fatalf("a call admind recorded was refused: %+v", response)
		}
		if evidenced.Context.OrderedBy != orderedBy {
			t.Fatalf("the call reads as ordered by %q, expected %q", evidenced.Context.OrderedBy, orderedBy)
		}
		if len(redemptions) != 1 || redemptions[0].DirectCallID != "call-1" || redemptions[0].ToolName != "message_send" || redemptions[0].RequesterPersonID != "person-sample" {
			t.Fatalf("admind was asked to redeem %+v", redemptions)
		}
	}
}

func TestADirectCallAdmindDoesNotRecognizeIsRefused(t *testing.T) {
	redemptions := []capabilities.DirectCallRedemption{}
	service := admindRedeemingDirectCalls(http.StatusConflict, `{"error":"no call by that id is being made"}`, &redemptions)

	_, response, isRefused := refusalOf(t, service, aCallToApprove(capabilities.ToolInvokeContext{RequesterPersonID: "person-sample", DirectCallID: "call-invented"}))

	if !isRefused || !strings.Contains(response.Message, "no call by that id") {
		t.Fatalf("a direct-call id admind never recorded ran: %+v", response)
	}
}

func TestACallNamingAnApprovalRunsOnlyWhenTheLedgerRedeemsIt(t *testing.T) {
	for _, testCase := range []struct {
		ledgerStatus int
		isDenied     bool
	}{
		{http.StatusOK, false},
		{http.StatusConflict, true},
	} {
		ledger := &blueclawLedgerAnswering{status: testCase.ledgerStatus}
		service := Service{Configuration: Configuration{BlueclawBaseURL: ledger.serve(t)}}
		request := aCallToApprove(capabilities.ToolInvokeContext{RequesterPersonID: "person-sample", HoldID: "held-4f2a91c0", TaskRunID: "run-1"})

		_, _, isDenied := refusalOf(t, service, request)

		if isDenied != testCase.isDenied {
			t.Fatalf("with the ledger answering %d, the call was denied=%v", testCase.ledgerStatus, isDenied)
		}
	}
}

func TestACallWithNoEvidenceIsRefusedWhateverItClaims(t *testing.T) {
	for name, input := range map[string]string{
		"a reply in the current thread":    `{"targetType":"currentThread","message":"안내"}`,
		"a direct message to the asker":    `{"targetType":"directMessage","message":"안내"}`,
		"a direct message to someone else": `{"targetType":"directMessage","personHint":"박예시","message":"안내"}`,
	} {
		t.Run(name, func(t *testing.T) {
			request := capabilities.ToolInvokeRequest{
				ToolName: "message_send",
				Input:    json.RawMessage(input),
				Context:  capabilities.ToolInvokeContext{RequesterPersonID: "person-sample", ConversationID: "conversation-1", ConversationType: "direct", ChannelID: "channel-1"},
			}

			_, response, isRefused := refusalOf(t, Service{}, request)

			if !isRefused {
				t.Fatal("a call nobody approved ran, so capabilityd judged it on what it said about itself")
			}
			assertCapabilityApprovalRequired(t, response, "message_send")
		})
	}
}

func TestEveryToolThatNeedsApprovalIsRefusedWithoutEvidence(t *testing.T) {
	for _, descriptor := range capabilityToolDescriptorsByCanonicalName {
		if !descriptor.RequiresApproval {
			continue
		}
		request := capabilities.ToolInvokeRequest{ToolName: descriptor.CanonicalName, Input: json.RawMessage(`{}`), Context: capabilities.ToolInvokeContext{RequesterPersonID: "person-sample"}}

		_, _, isRefused := Service{}.requestWithItsEvidence(context.Background(), request, descriptor)

		if !isRefused {
			t.Errorf("%s ran with no hold and no direct-call record", descriptor.CanonicalName)
		}
	}
}
