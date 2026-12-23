package admind

import (
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"sync"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

const directCallRedemptionPath = "/capability/api/direct-call/redeem"

var (
	errDirectCallUnknown       = errors.New("no call by that id is being made")
	errDirectCallAnotherCall   = errors.New("that id was recorded for a different call")
	errDirectCallAnotherPerson = errors.New("that id was recorded for someone else")
)

type directCallRecord struct {
	orderedBy         string
	requesterPersonID string
	toolName          string
	toolInput         string
}

type directCallLedger struct {
	mutex   sync.Mutex
	records map[string]directCallRecord
}

func (ledger *directCallLedger) open(orderedBy string, requesterPersonID string, toolName string, toolInput json.RawMessage) string {
	ledger.mutex.Lock()
	defer ledger.mutex.Unlock()
	if ledger.records == nil {
		ledger.records = map[string]directCallRecord{}
	}
	directCallID := "call_" + randomHex(16)
	ledger.records[directCallID] = directCallRecord{
		orderedBy:         orderedBy,
		requesterPersonID: strings.TrimSpace(requesterPersonID),
		toolName:          strings.TrimSpace(toolName),
		toolInput:         canonicalToolInput(toolInput),
	}
	return directCallID
}

func (ledger *directCallLedger) close(directCallID string) {
	ledger.mutex.Lock()
	defer ledger.mutex.Unlock()
	delete(ledger.records, directCallID)
}

func (ledger *directCallLedger) redeem(redemption capabilities.DirectCallRedemption) (string, error) {
	ledger.mutex.Lock()
	defer ledger.mutex.Unlock()
	directCallID := strings.TrimSpace(redemption.DirectCallID)
	record, isRecorded := ledger.records[directCallID]
	if !isRecorded {
		return "", errDirectCallUnknown
	}
	if record.requesterPersonID != strings.TrimSpace(redemption.RequesterPersonID) {
		return "", errDirectCallAnotherPerson
	}
	if record.toolName != strings.TrimSpace(redemption.ToolName) || record.toolInput != canonicalToolInput(redemption.ToolInput) {
		return "", errDirectCallAnotherCall
	}
	delete(ledger.records, directCallID)
	return record.orderedBy, nil
}

func canonicalToolInput(toolInput json.RawMessage) string {
	var decoded any
	if len(strings.TrimSpace(string(toolInput))) == 0 || json.Unmarshal(toolInput, &decoded) != nil {
		return "{}"
	}
	if decoded == nil {
		return "{}"
	}
	canonical, _ := json.Marshal(decoded)
	return string(canonical)
}

func (service *Service) handleDirectCallRedemption(responseWriter http.ResponseWriter, request *http.Request) {
	if request.Method != http.MethodPost {
		http.Error(responseWriter, "a direct call is redeemed with POST", http.StatusMethodNotAllowed)
		return
	}
	if !arrivedOnRequesterSocket(request) {
		http.Error(responseWriter, "a direct call is redeemed over the socket capabilityd holds", http.StatusForbidden)
		return
	}
	var redemption capabilities.DirectCallRedemption
	if errorValue := decodeOptionalJSONBody(request.Body, &redemption); errorValue != nil {
		http.Error(responseWriter, "that is not a redemption this device can read", http.StatusBadRequest)
		return
	}
	orderedBy, errorValue := service.directCalls.redeem(redemption)
	if errorValue != nil {
		responseWriter.Header().Set("Content-Type", "application/json")
		responseWriter.WriteHeader(http.StatusConflict)
		_ = json.NewEncoder(responseWriter).Encode(map[string]string{"error": errorValue.Error()})
		return
	}
	service.writeJSON(responseWriter, capabilities.DirectCallRedeemed{OrderedBy: orderedBy})
}
