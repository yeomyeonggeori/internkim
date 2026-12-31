package capabilityd

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
)

const relayRequestedReadPath = "/conversations/read"

type relayRequestedRead struct {
	Requester       string `json:"requester"`
	ConversationID  string `json:"conversationID"`
	MessageID       string `json:"messageID,omitempty"`
	ThreadMessageID string `json:"threadMessageID,omitempty"`
}

func (service Service) markReadThroughTheRelay(ctx context.Context, read relayRequestedRead) error {
	if strings.TrimSpace(read.Requester) == "" {
		return errors.New("a conversation is read by the person who asked, and this request names nobody")
	}
	document, errorValue := json.Marshal(read)
	if errorValue != nil {
		return errorValue
	}
	address := strings.TrimRight(service.Configuration.WithDefaults().RelayBaseURL, "/") + relayRequestedReadPath
	request, errorValue := http.NewRequestWithContext(ctx, http.MethodPost, address, bytes.NewReader(document))
	if errorValue != nil {
		return errorValue
	}
	request.Header.Set("Content-Type", "application/json")
	response, errorValue := service.httpClient().Do(request)
	if errorValue != nil {
		return fmt.Errorf("the relay at %s could not be asked to mark a conversation read: %w", address, errorValue)
	}
	defer response.Body.Close()
	if response.StatusCode == http.StatusOK {
		return nil
	}
	answer, _ := io.ReadAll(io.LimitReader(response.Body, 4096))
	var refusal struct {
		Reason string `json:"error"`
	}
	if json.Unmarshal(answer, &refusal) != nil || refusal.Reason == "" {
		refusal.Reason = strings.TrimSpace(string(answer))
	}
	return fmt.Errorf("the relay answered %d: %s", response.StatusCode, refusal.Reason)
}
