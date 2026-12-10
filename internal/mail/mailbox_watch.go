package mail

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/emersion/go-imap/v2"
	"github.com/emersion/go-imap/v2/imapclient"
)

const idleEndWait = 30 * time.Second

var ErrIdleUnsupported = errors.New("the IMAP server does not offer IDLE")

type MailboxWatch struct {
	Account  Account
	Renewal  time.Duration
	Watching func()
	Changed  func()
}

func (watch MailboxWatch) Watch(ctx context.Context) error {
	client, errorValue := dialIMAPClient(watch.Account, watch.changeHandler())
	if errorValue != nil {
		return errorValue
	}
	defer client.Close()
	if !client.Caps().Has(imap.CapIdle) {
		return ErrIdleUnsupported
	}
	if _, errorValue := client.Select(watch.Account.DefaultMailbox, &imap.SelectOptions{ReadOnly: true}).Wait(); errorValue != nil {
		return fmt.Errorf("examining %s: %w", watch.Account.DefaultMailbox, errorValue)
	}
	watch.Watching()
	for {
		if errorValue := idleUntilRenewal(ctx, client, watch.Renewal); errorValue != nil {
			return errorValue
		}
	}
}

func (watch MailboxWatch) changeHandler() *imapclient.UnilateralDataHandler {
	return &imapclient.UnilateralDataHandler{
		Mailbox: func(data *imapclient.UnilateralDataMailbox) {
			if data.NumMessages != nil {
				watch.Changed()
			}
		},
		Expunge: func(uint32) {
			watch.Changed()
		},
		Fetch: func(message *imapclient.FetchMessageData) {
			_, _ = message.Collect()
			watch.Changed()
		},
	}
}

func idleUntilRenewal(ctx context.Context, client *imapclient.Client, renewal time.Duration) error {
	idle, errorValue := client.Idle()
	if errorValue != nil {
		return fmt.Errorf("starting IDLE: %w", errorValue)
	}
	ended := make(chan error, 1)
	go func() { ended <- idle.Wait() }()
	renewalTimer := time.NewTimer(renewal)
	defer renewalTimer.Stop()
	select {
	case errorValue := <-ended:
		return idleEndedByTheServer(errorValue)
	case <-ctx.Done():
		_ = idle.Close()
		return ctx.Err()
	case <-renewalTimer.C:
	}
	if errorValue := idle.Close(); errorValue != nil {
		return fmt.Errorf("ending IDLE to renew it: %w", errorValue)
	}
	return idleEndAnswer(ended)
}

func idleEndedByTheServer(errorValue error) error {
	if errorValue != nil {
		return fmt.Errorf("IDLE ended: %w", errorValue)
	}
	return errors.New("the IMAP server ended IDLE")
}

func idleEndAnswer(ended <-chan error) error {
	select {
	case errorValue := <-ended:
		return errorValue
	case <-time.After(idleEndWait):
		return fmt.Errorf("the IMAP server did not answer the end of IDLE within %s", idleEndWait)
	}
}
