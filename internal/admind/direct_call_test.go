package admind

import (
	"encoding/json"
	"errors"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

func redemptionOf(directCallID string, requesterPersonID string, toolInput string) capabilities.DirectCallRedemption {
	return capabilities.DirectCallRedemption{DirectCallID: directCallID, RequesterPersonID: requesterPersonID, ToolName: "task_delete", ToolInput: json.RawMessage(toolInput)}
}

func TestADirectCallRedeemsOnceForTheExactCallItRecorded(t *testing.T) {
	var ledger directCallLedger
	directCallID := ledger.open(capabilities.OrderedByRequester, "person-sample", "task_delete", json.RawMessage(`{"taskHint":"주간 보고","note":"정리"}`))

	orderedBy, errorValue := ledger.redeem(redemptionOf(directCallID, "person-sample", `{"note":"정리","taskHint":"주간 보고"}`))

	if errorValue != nil || orderedBy != capabilities.OrderedByRequester {
		t.Fatalf("the recorded call redeemed as %q with %v", orderedBy, errorValue)
	}
	if _, errorValue := ledger.redeem(redemptionOf(directCallID, "person-sample", `{"note":"정리","taskHint":"주간 보고"}`)); !errors.Is(errorValue, errDirectCallUnknown) {
		t.Fatalf("a direct call redeemed twice: %v", errorValue)
	}
}

func TestADirectCallNeverRedeemsForAnotherCall(t *testing.T) {
	for name, redemption := range map[string]capabilities.DirectCallRedemption{
		"another input":  redemptionOf("", "person-sample", `{"taskHint":"다른 업무"}`),
		"another person": redemptionOf("", "person-other", `{"taskHint":"주간 보고"}`),
		"an invented id": redemptionOf("call_invented", "person-sample", `{"taskHint":"주간 보고"}`),
	} {
		t.Run(name, func(t *testing.T) {
			var ledger directCallLedger
			directCallID := ledger.open(capabilities.OrderedByRequester, "person-sample", "task_delete", json.RawMessage(`{"taskHint":"주간 보고"}`))
			if redemption.DirectCallID == "" {
				redemption.DirectCallID = directCallID
			}

			if _, errorValue := ledger.redeem(redemption); errorValue == nil {
				t.Fatal("a direct call redeemed for a call it never recorded")
			}
		})
	}
}

func TestADirectCallClosedWhenItsRequestEndsRedeemsNothing(t *testing.T) {
	var ledger directCallLedger
	directCallID := ledger.open(capabilities.OrderedByCompany, "person-sample", "task_delete", json.RawMessage(`{}`))
	ledger.close(directCallID)

	if _, errorValue := ledger.redeem(redemptionOf(directCallID, "person-sample", `{}`)); !errors.Is(errorValue, errDirectCallUnknown) {
		t.Fatalf("a call whose request ended still redeemed: %v", errorValue)
	}
}
