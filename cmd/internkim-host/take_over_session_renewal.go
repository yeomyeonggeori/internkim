package main

import (
	"context"
	"fmt"
	"log"
	"sync"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/box"
	"github.com/yeomyeonggeori/internkim/internal/companyhost"
	"github.com/yeomyeonggeori/internkim/internal/runtime/blueclaw"
)

const (
	takeOverSessionRetryWait    = time.Minute
	takeOverSessionAttempts     = 3
	takeOverSessionFirstBackoff = 2 * time.Second
	takeOverAcknowledgementWait = 5 * time.Second
)

type takeOverSession struct {
	Path  string
	Ask   func(context.Context, *int64) (box.Session, error)
	Write func(context.Context, box.Session) error
	lease *takeOverLease
}

type takeOverLease struct {
	mutex        sync.Mutex
	session      box.Session
	acknowledged *int64
}

func newTakeOverSession(path string, ask func(context.Context, *int64) (box.Session, error), write func(context.Context, box.Session) error, claim box.Session) takeOverSession {
	return takeOverSession{Path: path, Ask: ask, Write: write, lease: &takeOverLease{session: claim}}
}

func (lease *takeOverLease) acknowledgment() *int64 {
	lease.mutex.Lock()
	defer lease.mutex.Unlock()
	if lease.session.Lease == nil {
		return nil
	}
	applied := lease.session.Lease.Transition
	lease.acknowledged = &applied
	return &applied
}

func (lease *takeOverLease) keep(session box.Session) {
	lease.mutex.Lock()
	defer lease.mutex.Unlock()
	lease.session = session
}

func (lease *takeOverLease) current() box.Session {
	lease.mutex.Lock()
	defer lease.mutex.Unlock()
	return lease.session
}

func (lease *takeOverLease) waitsToAcknowledge() bool {
	lease.mutex.Lock()
	defer lease.mutex.Unlock()
	return lease.session.Lease != nil && (lease.acknowledged == nil || *lease.acknowledged != lease.session.Lease.Transition)
}

func (session takeOverSession) renew(ctx context.Context) (box.Session, error) {
	asked, errorValue := session.Ask(ctx, session.lease.acknowledgment())
	if errorValue != nil {
		return box.Session{}, fmt.Errorf("asking for the session this box finishes the take-over with: %w", errorValue)
	}
	if errorValue := keepTheTakeOverSession(session.Path, asked.Session.AccessToken); errorValue != nil {
		return box.Session{}, fmt.Errorf("keeping the session this box finishes the take-over with: %w", errorValue)
	}
	session.lease.keep(asked)
	return asked, nil
}

func (session takeOverSession) keepBeating(ctx context.Context) {
	for {
		held := session.lease.current()
		if held.Lease != nil {
			if errorValue := session.Write(ctx, held); errorValue != nil && ctx.Err() == nil {
				log.Printf("the store did not accept this box's heartbeat while it takes the company over: %v", errorValue)
			}
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(box.HeartbeatEvery):
		}
	}
}

func (session takeOverSession) keepFresh(ctx context.Context) {
	wait := time.Duration(0)
	for {
		select {
		case <-ctx.Done():
			return
		case <-time.After(wait):
		}
		renewed, errorValue := session.renew(ctx)
		if errorValue != nil {
			log.Printf("%v; trying again in %s", errorValue, takeOverSessionRetryWait)
			wait = takeOverSessionRetryWait
			continue
		}
		wait = untilTheNextRenewal(renewed)
		if session.lease.waitsToAcknowledge() {
			wait = takeOverAcknowledgementWait
		}
	}
}

func untilTheNextRenewal(renewed box.Session) time.Duration {
	return max(time.Until(time.Unix(renewed.Session.ExpiresAt, 0))-box.SessionRenewalMargin, takeOverSessionRetryWait)
}

func (session takeOverSession) fresh() (string, error) {
	backoff := takeOverSessionFirstBackoff
	for attempt := 1; ; attempt++ {
		renewed, errorValue := session.renew(context.Background())
		if errorValue == nil {
			return renewed.Session.AccessToken, nil
		}
		if attempt == takeOverSessionAttempts {
			return "", fmt.Errorf("%w; the company's services were not started, and this box tries the take-over again by itself", errorValue)
		}
		log.Printf("%v; trying again in %s", errorValue, backoff)
		time.Sleep(backoff)
		backoff *= 2
	}
}

func askingForThisBoxClaim() (func(context.Context, *int64) (box.Session, error), error) {
	identity, errorValue := box.LoadIdentity(blueclaw.CompanyHostBoxStatePath)
	if errorValue != nil {
		return nil, errorValue
	}
	appURL, errorValue := appURLThisBoxAnswersTo()
	if errorValue != nil {
		return nil, errorValue
	}
	client := box.Client{AppURL: appURL}
	return func(ctx context.Context, acknowledged *int64) (box.Session, error) {
		session, isClaimed, errorValue := client.Session(ctx, identity, thisBoxRelease(), acknowledged)
		if errorValue != nil {
			return box.Session{}, errorValue
		}
		if !isClaimed {
			return box.Session{}, fmt.Errorf("no company holds this box any longer")
		}
		return session, nil
	}, nil
}

func appURLThisBoxAnswersTo() (string, error) {
	if remembered := box.RememberedAppURL(blueclaw.CompanyHostBoxStatePath); remembered != "" {
		return remembered, nil
	}
	connection, errorValue := companyhost.ReadConnection(companyhost.CurrentConnectionPath())
	if errorValue != nil {
		return "", fmt.Errorf("this box remembers no address to ask for its session at, and its connection could not be read: %w", errorValue)
	}
	if connection.AppURL == "" {
		return "", fmt.Errorf("this box remembers no address to ask for its session at, and %s names none", companyhost.CurrentConnectionPath())
	}
	return connection.AppURL, nil
}
