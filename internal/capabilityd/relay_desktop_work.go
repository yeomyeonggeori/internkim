package capabilityd

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"strings"
	"time"
)

const (
	relayDesktopWorkPath          = "/desktop-work"
	relayHasNoGatewayStatus       = http.StatusNotImplemented
	relayDidNotReachGatewayStatus = http.StatusBadGateway
	noDesktopTookTheWorkStatus    = http.StatusServiceUnavailable
	desktopIsBusyReason           = "busy"
	desktopCannotRunReason        = "cannot_run"
	desktopWorkPatience           = 150 * time.Second
	desktopWorkNotSentConsequence = "so the desktop work was not sent and whether a computer of the requester's is taking desktop work was not asked"
)

var (
	errNoDesktopTookTheWork         = errors.New("no desktop of the requester's took the work")
	errDesktopCannotRunIt           = errors.New("the requester's computer is connected but cannot run this work")
	errDesktopIsBusy                = errors.New("the requester's computer is busy with other work of theirs, so nothing was done there; try again shortly")
	errDesktopUnavailableOnThisHost = errors.New("desktop_unavailable_on_this_host")
)

type desktopWork struct {
	RequestID    string          `json:"requestID"`
	DesktopOwner string          `json:"desktopOwner"`
	Needs        string          `json:"needs,omitempty"`
	IsAside      bool            `json:"isAside,omitempty"`
	Work         json.RawMessage `json:"work"`
}

type desktopWorkNotRun struct {
	reason error
}

func (notRun desktopWorkNotRun) Error() string {
	return notRun.reason.Error()
}

func (notRun desktopWorkNotRun) Unwrap() error {
	return notRun.reason
}

func isDesktopWorkNotRun(errorValue error) bool {
	var notRun desktopWorkNotRun
	return errors.As(errorValue, &notRun)
}

type gatewayAnswer struct {
	Status int             `json:"status"`
	Body   json.RawMessage `json:"body"`
}

func (service Service) handDesktopWorkToTheRelay(ctx context.Context, work desktopWork) (json.RawMessage, error) {
	answered, errorValue := service.postToTheRelay(ctx, work)
	if errorValue != nil {
		return nil, errorValue
	}
	if answered.Status == noDesktopTookTheWorkStatus {
		return nil, desktopWorkNotRun{reasonNoDesktopTookTheWork(answered.Body)}
	}
	if answered.Status != http.StatusOK {
		return nil, fmt.Errorf("the gateway answered %d to desktop work: %s", answered.Status, answered.Body)
	}
	return answered.Body, nil
}

func reasonNoDesktopTookTheWork(body json.RawMessage) error {
	var refused struct {
		Error  string `json:"error"`
		Reason string `json:"reason"`
	}
	_ = json.Unmarshal(body, &refused)
	if refused.Reason == desktopIsBusyReason {
		return errDesktopIsBusy
	}
	if refused.Reason == desktopCannotRunReason {
		return fmt.Errorf("%w: %w: %s", errNoDesktopTookTheWork, errDesktopCannotRunIt, refused.Error)
	}
	return fmt.Errorf("%w: %s", errNoDesktopTookTheWork, refused.Error)
}

func (service Service) postToTheRelay(ctx context.Context, work desktopWork) (gatewayAnswer, error) {
	document, errorValue := json.Marshal(work)
	if errorValue != nil {
		return gatewayAnswer{}, errorValue
	}
	address := strings.TrimRight(service.Configuration.WithDefaults().RelayBaseURL, "/") + relayDesktopWorkPath
	request, errorValue := http.NewRequestWithContext(ctx, http.MethodPost, address, bytes.NewReader(document))
	if errorValue != nil {
		return gatewayAnswer{}, errorValue
	}
	request.Header.Set("Content-Type", "application/json")
	response, errorValue := service.desktopWorkClient().Do(request)
	if isUnanswered(errorValue) {
		return gatewayAnswer{}, desktopWorkNotRun{fmt.Errorf("%w: the relay at %s did not answer (%v), %s", errDesktopUnavailableOnThisHost, address, errorValue, desktopWorkNotSentConsequence)}
	}
	if errorValue != nil {
		return gatewayAnswer{}, fmt.Errorf("handing desktop work to the relay at %s: %w", address, errorValue)
	}
	defer response.Body.Close()
	if response.StatusCode == relayHasNoGatewayStatus {
		return gatewayAnswer{}, desktopWorkNotRun{fmt.Errorf("%w: the relay at %s has no gateway to hand desktop work to, %s", errDesktopUnavailableOnThisHost, address, desktopWorkNotSentConsequence)}
	}
	if response.StatusCode == relayDidNotReachGatewayStatus {
		detail, _ := io.ReadAll(io.LimitReader(response.Body, 4096))
		return gatewayAnswer{}, fmt.Errorf("%w: the relay at %s got no answer from the gateway (%s), so whether a computer of the requester's took the desktop work is not known", errDesktopUnavailableOnThisHost, address, strings.TrimSpace(string(detail)))
	}
	if response.StatusCode != http.StatusOK {
		detail, _ := io.ReadAll(io.LimitReader(response.Body, 4096))
		return gatewayAnswer{}, fmt.Errorf("the relay at %s answered %d to desktop work: %s", address, response.StatusCode, strings.TrimSpace(string(detail)))
	}
	var answered gatewayAnswer
	if errorValue := json.NewDecoder(response.Body).Decode(&answered); errorValue != nil {
		return gatewayAnswer{}, fmt.Errorf("the answer to desktop work: %w", errorValue)
	}
	return answered, nil
}

func (service Service) desktopWorkClient() *http.Client {
	client := *service.httpClient()
	client.Timeout = max(client.Timeout, desktopWorkPatience)
	return &client
}

func isUnanswered(errorValue error) bool {
	var operation *net.OpError
	return errors.As(errorValue, &operation) && operation.Op == "dial"
}
