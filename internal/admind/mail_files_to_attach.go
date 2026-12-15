package admind

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"

	"github.com/yeomyeonggeori/internkim/internal/mail"
)

const (
	relayFileReadPath   = "/files/read"
	relayFilenameHeader = "X-Internkim-Filename"
	relayRefusalLimit   = 64 << 10
)

func (service *Service) filesToAttach(ctx context.Context, senderEmail string, paths []string) ([]mail.AttachedFile, error) {
	files := make([]mail.AttachedFile, 0, len(paths))
	bytesLeft := int64(mail.LargestAttachmentBytes)
	for _, path := range paths {
		file, errorValue := service.fileToAttach(ctx, senderEmail, path, bytesLeft)
		if errorValue != nil {
			return nil, errorValue
		}
		bytesLeft -= int64(len(file.Content))
		files = append(files, file)
	}
	return files, nil
}

func (service *Service) fileToAttach(ctx context.Context, senderEmail string, path string, bytesLeft int64) (mail.AttachedFile, error) {
	response, errorValue := service.askTheRelayToRead(ctx, senderEmail, path, bytesLeft)
	if errorValue != nil {
		return mail.AttachedFile{}, errorValue
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return mail.AttachedFile{}, refusalToAttach(path, response)
	}
	content, errorValue := io.ReadAll(io.LimitReader(response.Body, bytesLeft+1))
	if errorValue != nil {
		return mail.AttachedFile{}, fmt.Errorf("%s: reading it from the company computer: %w", path, errorValue)
	}
	if int64(len(content)) > bytesLeft {
		return mail.AttachedFile{}, mail.Refusal{Status: http.StatusRequestEntityTooLarge, Reason: fmt.Sprintf("the attachments come to more than the %d bytes one message may carry", mail.LargestAttachmentBytes)}
	}
	filename, errorValue := url.PathUnescape(response.Header.Get(relayFilenameHeader))
	if errorValue != nil {
		return mail.AttachedFile{}, fmt.Errorf("%s: the company computer named it %q: %w", path, response.Header.Get(relayFilenameHeader), errorValue)
	}
	return mail.AttachedFile{Filename: filename, ContentType: response.Header.Get("Content-Type"), Content: content}, nil
}

func (service *Service) askTheRelayToRead(ctx context.Context, senderEmail string, path string, largestBytes int64) (*http.Response, error) {
	document, errorValue := json.Marshal(map[string]any{"requester": senderEmail, "path": path, "largestBytes": largestBytes})
	if errorValue != nil {
		return nil, errorValue
	}
	address := strings.TrimRight(service.Configuration.RelayBaseURL, "/") + relayFileReadPath
	request, errorValue := http.NewRequestWithContext(ctx, http.MethodPost, address, bytes.NewReader(document))
	if errorValue != nil {
		return nil, errorValue
	}
	request.Header.Set("Content-Type", "application/json")
	response, errorValue := service.httpClient().Do(request)
	if errorValue != nil {
		return nil, fmt.Errorf("%s: the company computer could not be asked for it: %w", path, errorValue)
	}
	return response, nil
}

func refusalToAttach(path string, response *http.Response) error {
	said, _ := io.ReadAll(io.LimitReader(response.Body, relayRefusalLimit))
	var refusal struct {
		Error string `json:"error"`
	}
	reason := strings.TrimSpace(string(said))
	if json.Unmarshal(said, &refusal) == nil && refusal.Error != "" {
		reason = refusal.Error
	}
	status := response.StatusCode
	if status >= http.StatusInternalServerError {
		status = http.StatusBadGateway
	}
	return mail.Refusal{Status: status, Reason: path + ": " + reason}
}
