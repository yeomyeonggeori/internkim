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

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

const (
	relayFileOpenPath      = "/files/open"
	relayFileMessengerPath = "/files/messenger"
	relayFileAnswerLimit   = 1 << 20
)

type messengerFileOwner string

const (
	keptUnderTheAgent     messengerFileOwner = ""
	keptUnderTheRequester messengerFileOwner = "requester"
)

type keptMessengerAttachment struct {
	Filename    string `json:"filename"`
	ContentType string `json:"contentType"`
	Address     string `json:"address"`
	Digest      string `json:"digest"`
	SizeBytes   int64  `json:"sizeBytes"`
}

type relayFileAsked struct {
	Requester   string             `json:"requester"`
	Path        string             `json:"path"`
	SentAs      messengerFileOwner `json:"sentAs,omitempty"`
	ContentType string             `json:"contentType,omitempty"`
}

func (service Service) askTheRelayAboutAFile(ctx context.Context, relayPath string, asked relayFileAsked, answer any) error {
	if strings.TrimSpace(asked.Requester) == "" {
		return fmt.Errorf("%s is sent as the person who asked, and this request names nobody", asked.Path)
	}
	return service.askTheRelayForAFile(ctx, relayPath, asked.Path, asked, answer)
}

func (service Service) askTheRelayForAFile(ctx context.Context, relayPath string, path string, asked any, answer any) error {
	document, errorValue := json.Marshal(asked)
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
		return relayRefusalOf(path, body, response.Status)
	}
	return json.Unmarshal(body, answer)
}

type fileRefusal struct {
	Kind   string `json:"kind"`
	Reason string `json:"error"`
	Path   string `json:"-"`
}

func (refusal fileRefusal) Error() string {
	if refusal.Path == "" {
		return refusal.Reason
	}
	return refusal.Path + ": " + refusal.Reason
}

func relayRefusalOf(path string, body []byte, status string) fileRefusal {
	refusal := fileRefusal{}
	if json.Unmarshal(body, &refusal) != nil || strings.TrimSpace(refusal.Reason) == "" {
		refusal.Reason = "the company computer answered " + status
	}
	refusal.Path = path
	return refusal
}

func failureCodeOf(errorValue error) string {
	var refusal fileRefusal
	if errors.As(errorValue, &refusal) && refusal.Kind != "" {
		return refusal.Kind
	}
	return "attachment_unavailable"
}

func (service Service) keptInTheMessenger(ctx context.Context, requesterEmail string, path string, owner messengerFileOwner) (keptMessengerAttachment, error) {
	var kept struct {
		Attachment keptMessengerAttachment `json:"attachment"`
	}
	errorValue := service.askTheRelayAboutAFile(ctx, relayFileMessengerPath, relayFileAsked{Requester: requesterEmail, Path: path, SentAs: owner}, &kept)
	return kept.Attachment, errorValue
}

func (service Service) openedForSending(ctx context.Context, requesterEmail string, path string) (capabilities.OpenedFile, error) {
	var opened struct {
		File capabilities.OpenedFile `json:"file"`
	}
	errorValue := service.askTheRelayAboutAFile(ctx, relayFileOpenPath, relayFileAsked{Requester: requesterEmail, Path: path}, &opened)
	opened.File.Path = path
	return opened.File, errorValue
}
