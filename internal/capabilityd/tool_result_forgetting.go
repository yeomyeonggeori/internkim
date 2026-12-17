package capabilityd

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"
)

const (
	toolResultForgettingPath    = "/admin/api/tool-results/forget"
	toolResultForgettingTimeout = 30 * time.Second
)

type forgottenToolResults struct {
	TaskRuns       int64 `json:"taskRuns"`
	ToolCalls      int64 `json:"toolCalls"`
	ModelExchanges int64 `json:"modelExchanges"`
}

type toolResultForgetting struct {
	RequesterPersonID string `json:"requesterPersonID"`
	ToolNamePrefix    string `json:"toolNamePrefix"`
}

func (service Service) forgetToolResults(ctx context.Context, forgetting toolResultForgetting) (forgottenToolResults, error) {
	if strings.TrimSpace(forgetting.RequesterPersonID) == "" {
		return forgottenToolResults{}, errors.New("the call names no requester person, so the ledger was not asked to forget anything")
	}
	document, errorValue := json.Marshal(forgetting)
	if errorValue != nil {
		return forgottenToolResults{}, errorValue
	}
	ctx, cancel := context.WithTimeout(ctx, toolResultForgettingTimeout)
	defer cancel()
	ledgerURL := strings.TrimRight(service.Configuration.WithDefaults().BlueclawBaseURL, "/") + toolResultForgettingPath
	httpRequest, errorValue := http.NewRequestWithContext(ctx, http.MethodPost, ledgerURL, bytes.NewReader(document))
	if errorValue != nil {
		return forgottenToolResults{}, errorValue
	}
	httpRequest.Header.Set("Content-Type", "application/json")
	response, errorValue := service.httpClient().Do(httpRequest)
	if errorValue != nil {
		return forgottenToolResults{}, fmt.Errorf("the task ledger could not be asked to forget: %w", errorValue)
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return forgottenToolResults{}, fmt.Errorf("the task ledger refused to forget: %s", refusalReasonOf(response))
	}
	var forgotten forgottenToolResults
	if errorValue := json.NewDecoder(response.Body).Decode(&forgotten); errorValue != nil {
		return forgottenToolResults{}, fmt.Errorf("the task ledger forgot, but its answer could not be read: %w", errorValue)
	}
	return forgotten, nil
}
