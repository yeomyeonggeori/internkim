package capabilityd

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

const (
	relayFileOpenPath      = "/files/open"
	relayFileMessengerPath = "/files/messenger"
	relayFileAnswerLimit   = 1 << 20
)

type keptMessengerAttachment struct {
	Filename    string `json:"filename"`
	ContentType string `json:"contentType"`
	Address     string `json:"address"`
	Digest      string `json:"digest"`
	SizeBytes   int64  `json:"sizeBytes"`
}

func (service Service) askTheRelayAboutAFile(ctx context.Context, relayPath string, requesterEmail string, path string, answer any) error {
	if strings.TrimSpace(requesterEmail) == "" {
		return fmt.Errorf("%s is sent as the person who asked, and this request names nobody", path)
	}
	document, errorValue := json.Marshal(map[string]string{"requester": requesterEmail, "path": path})
	if errorValue != nil {
		return errorValue
	}
	address := strings.TrimRight(service.Configuration.WithDefaults().RelayBaseURL, "/") + relayPath
	request, errorValue := http.NewRequestWithContext(ctx, http.MethodPost, address, bytes.NewReader(document))
	if errorValue != nil {
		return errorValue
	}
	request.Header.Set("Content-Type", "application/json")
	response, errorValue := service.httpClient().Do(request)
	if errorValue != nil {
		return fmt.Errorf("%s: the company computer could not be asked for it: %w", path, errorValue)
	}
	defer response.Body.Close()
	body, errorValue := io.ReadAll(io.LimitReader(response.Body, relayFileAnswerLimit))
	if errorValue != nil {
		return errorValue
	}
	if response.StatusCode != http.StatusOK {
		return fmt.Errorf("%s: %s", path, relayRefusalOf(body, response.Status))
	}
	return json.Unmarshal(body, answer)
}

func relayRefusalOf(body []byte, status string) string {
	var refusal struct {
		Error string `json:"error"`
	}
	if json.Unmarshal(body, &refusal) == nil && strings.TrimSpace(refusal.Error) != "" {
		return refusal.Error
	}
	return "the company computer answered " + status
}

func (service Service) keptInTheMessenger(ctx context.Context, requesterEmail string, path string) (keptMessengerAttachment, error) {
	var kept struct {
		Attachment keptMessengerAttachment `json:"attachment"`
	}
	errorValue := service.askTheRelayAboutAFile(ctx, relayFileMessengerPath, requesterEmail, path, &kept)
	return kept.Attachment, errorValue
}

func (service Service) openedForSending(ctx context.Context, requesterEmail string, path string) (capabilities.OpenedFile, error) {
	var opened struct {
		File capabilities.OpenedFile `json:"file"`
	}
	errorValue := service.askTheRelayAboutAFile(ctx, relayFileOpenPath, requesterEmail, path, &opened)
	opened.File.Path = path
	return opened.File, errorValue
}
