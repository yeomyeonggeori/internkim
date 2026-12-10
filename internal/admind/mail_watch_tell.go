package admind

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"strings"
)

const relayMailChangedPath = "/mail-changed"

func (service *Service) tellMailChangesAsTheySettle(ctx context.Context, watched watchedMailAccount, changes chan struct{}) {
	for {
		select {
		case <-ctx.Done():
			return
		case <-changes:
		}
		if !waitUnlessDone(ctx, service.mailWatchTiming.quietPeriod) {
			return
		}
		select {
		case <-changes:
		default:
		}
		service.tellMailChanged(ctx, watched)
		service.announceWatchedMail(ctx, watched.account)
	}
}

func (service *Service) tellMailChanged(ctx context.Context, watched watchedMailAccount) {
	if errorValue := service.tellTheRelayMailChanged(ctx, watched); errorValue != nil {
		log.Printf("mail watch: %s's browsers were not told their mail changed: %v", watched.account.ActorEmail, errorValue)
	}
}

func (service *Service) tellTheRelayMailChanged(ctx context.Context, watched watchedMailAccount) error {
	body, errorValue := json.Marshal(map[string]string{"memberID": watched.memberID, "mailbox": watched.account.DefaultMailbox})
	if errorValue != nil {
		return errorValue
	}
	address := strings.TrimRight(service.Configuration.RelayBaseURL, "/") + relayMailChangedPath
	request, errorValue := http.NewRequestWithContext(ctx, http.MethodPost, address, bytes.NewReader(body))
	if errorValue != nil {
		return errorValue
	}
	request.Header.Set("Content-Type", "application/json")
	response, errorValue := service.httpClient().Do(request)
	if errorValue != nil {
		return errorValue
	}
	defer response.Body.Close()
	if response.StatusCode >= http.StatusMultipleChoices {
		return fmt.Errorf("the relay answered %s", response.Status)
	}
	return nil
}
