package main

import (
	"context"
	"errors"
	"log"
	"os"
	"sync"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/box"
	"github.com/yeomyeonggeori/internkim/internal/companyhost"
)

const followedEvery = 10 * time.Second

type latestSession func() (box.Session, box.Keyring)

type keeping struct {
	mutex   sync.Mutex
	session box.Session
	keyring box.Keyring
	stop    context.CancelFunc
	stopped chan struct{}
}

var (
	liveDatabaseKeeping keeping
	fileJournalKeeping  keeping
)

func followTheHolder(ctx context.Context, session box.Session, keyring box.Keyring) {
	liveDatabaseKeeping.start(ctx, session, keyring, keepTheDatabaseLiveUntilStopped)
	fileJournalKeeping.start(ctx, session, keyring, followTheFileJournalUntilStopped)
}

func stopFollowingTheHolder() {
	liveDatabaseKeeping.end()
	fileJournalKeeping.end()
}

func forgetWhatThisBoxFollowed() error {
	stopFollowingTheHolder()
	return errors.Join(forgetTheLiveDatabase(), thisBoxFollowedFileJournal().Forget())
}

func letGoOfTheCompanyThisBoxFollowed() error {
	if !thisBoxFollowedFileJournal().IsKept() {
		return forgetWhatThisBoxFollowed()
	}
	stopFollowingTheHolder()
	log.Printf("no company holds this box any longer, so it removes the company it followed: the files, the people's accounts and the live copy of the database")
	if errorValue := companyhost.ForgetEveryCompany(thisComputer{}, os.Stdout); errorValue != nil {
		return errorValue
	}
	return forgetWhatThisBoxFollowed()
}

func (keeping *keeping) start(ctx context.Context, session box.Session, keyring box.Keyring, keep func(context.Context, latestSession)) {
	keeping.mutex.Lock()
	defer keeping.mutex.Unlock()
	keeping.session, keeping.keyring = session, keyring
	if keeping.stop != nil {
		return
	}
	running, stop := context.WithCancel(ctx)
	stopped := make(chan struct{})
	keeping.stop, keeping.stopped = stop, stopped
	go func() {
		defer close(stopped)
		keep(running, keeping.latest)
	}()
}

func (keeping *keeping) end() {
	keeping.mutex.Lock()
	stop, stopped := keeping.stop, keeping.stopped
	keeping.stop, keeping.stopped = nil, nil
	keeping.mutex.Unlock()
	if stop == nil {
		return
	}
	stop()
	<-stopped
}

func (keeping *keeping) latest() (box.Session, box.Keyring) {
	keeping.mutex.Lock()
	defer keeping.mutex.Unlock()
	return keeping.session, keeping.keyring
}

func waitToFollowAgain(ctx context.Context, wait time.Duration) bool {
	select {
	case <-ctx.Done():
		return false
	case <-time.After(wait):
		return true
	}
}
