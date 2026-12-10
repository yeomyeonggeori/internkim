package admind

import (
	"context"
	"errors"
	"log"
	"strings"
	"sync"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/mail"
)

type mailWatchTiming struct {
	idleRenewal       time.Duration
	quietPeriod       time.Duration
	firstRetry        time.Duration
	longestRetry      time.Duration
	reconcileInterval time.Duration
}

var defaultMailWatchTiming = mailWatchTiming{
	idleRenewal:       10 * time.Minute,
	quietPeriod:       time.Second,
	firstRetry:        5 * time.Second,
	longestRetry:      4 * time.Minute,
	reconcileInterval: 5 * time.Minute,
}

type watchedMailAccount struct {
	account  mail.Account
	memberID string
}

type mailWatchIdentity struct {
	host     string
	port     int
	security string
	username string
	password string
	mailbox  string
	memberID string
}

func (watched watchedMailAccount) identity() mailWatchIdentity {
	return mailWatchIdentity{
		host:     watched.account.IMAPHost,
		port:     watched.account.IMAPPort,
		security: watched.account.IMAPSecurity,
		username: watched.account.IMAPUsername,
		password: watched.account.IMAPPassword,
		mailbox:  watched.account.DefaultMailbox,
		memberID: watched.memberID,
	}
}

type mailWatcher struct {
	identity mailWatchIdentity
	stop     context.CancelFunc
}

type mailWatchers struct {
	mutex   sync.Mutex
	running map[string]mailWatcher
}

func (watchers *mailWatchers) reconcile(ctx context.Context, wanted map[string]watchedMailAccount, watch func(context.Context, watchedMailAccount)) {
	watchers.mutex.Lock()
	defer watchers.mutex.Unlock()
	for actorEmail, watcher := range watchers.running {
		if still, isWanted := wanted[actorEmail]; isWanted && still.identity() == watcher.identity {
			continue
		}
		watcher.stop()
		delete(watchers.running, actorEmail)
	}
	for actorEmail, watched := range wanted {
		if _, isRunning := watchers.running[actorEmail]; isRunning {
			continue
		}
		watchContext, stop := context.WithCancel(ctx)
		watchers.running[actorEmail] = mailWatcher{identity: watched.identity(), stop: stop}
		go watch(watchContext, watched)
	}
}

func (service *Service) askForTheWatchedMailAccounts() {
	select {
	case service.mailWatchAsked <- struct{}{}:
	default:
	}
}

func (service *Service) keepMailWatched(ctx context.Context) {
	watchers := &mailWatchers{running: map[string]mailWatcher{}}
	for {
		service.reconcileMailWatchers(ctx, watchers)
		select {
		case <-ctx.Done():
			return
		case <-service.mailWatchAsked:
		case <-time.After(service.mailWatchTiming.reconcileInterval):
		}
	}
}

func (service *Service) reconcileMailWatchers(ctx context.Context, watchers *mailWatchers) {
	wanted, errorValue := service.mailAccountsToWatch(ctx)
	if errorValue != nil {
		log.Printf("mail watch: the accounts are unreadable, so the watched ones stay as they are: %v", errorValue)
		return
	}
	watchers.reconcile(ctx, wanted, service.watchMailAccount)
}

func (service *Service) mailAccountsToWatch(ctx context.Context) (map[string]watchedMailAccount, error) {
	client := service.centralPlane()
	if client == nil {
		return nil, errNoCompanyDirectory
	}
	accounts, errorValue := client.MailAccounts(ctx)
	if errorValue != nil {
		return nil, errorValue
	}
	wanted := map[string]watchedMailAccount{}
	for _, held := range accounts {
		opened, errorValue := service.mailPasswords(accountOfRecord(held.ActorEmail, held), held.MemberID)
		if errorValue != nil {
			log.Printf("mail watch: %v", errorValue)
			continue
		}
		account := mail.NormalizeAccount(opened)
		if !account.IsConfigured() || strings.TrimSpace(held.MemberID) == "" {
			continue
		}
		wanted[account.ActorEmail] = watchedMailAccount{account: account, memberID: held.MemberID}
	}
	return wanted, nil
}

func (service *Service) watchMailAccount(ctx context.Context, watched watchedMailAccount) {
	ctx, stop := context.WithCancel(ctx)
	defer stop()
	changes := make(chan struct{}, 1)
	go service.tellMailChangesAsTheySettle(ctx, watched, changes)
	timing := service.mailWatchTiming
	retry := timing.firstRetry
	for {
		startedAt := time.Now()
		errorValue := service.watchMailboxUntilItEnds(ctx, watched, changes)
		if ctx.Err() != nil {
			return
		}
		if errors.Is(errorValue, mail.ErrIdleUnsupported) {
			log.Printf("mail watch: %s offers no IDLE, so %s's %s is not watched and the browser's own refresh covers it",
				watched.account.IMAPHost, watched.account.ActorEmail, watched.account.DefaultMailbox)
			return
		}
		if time.Since(startedAt) > timing.longestRetry {
			retry = timing.firstRetry
		}
		log.Printf("mail watch: %s's %s is unwatched: %v; watching again in %s",
			watched.account.ActorEmail, watched.account.DefaultMailbox, errorValue, retry)
		if !waitUnlessDone(ctx, retry) {
			return
		}
		retry = min(retry*2, timing.longestRetry)
	}
}

func (service *Service) watchMailboxUntilItEnds(ctx context.Context, watched watchedMailAccount, changes chan<- struct{}) error {
	inbox := service.mailInboxes.of(watched.account.ActorEmail)
	isWatching := false
	defer func() {
		if isWatching {
			inbox.watchers.Add(-1)
		}
	}()
	return mail.MailboxWatch{
		Account: watched.account,
		Renewal: service.mailWatchTiming.idleRenewal,
		Watching: func() {
			isWatching = true
			inbox.watchers.Add(1)
			go service.announceWatchedMail(ctx, watched.account)
		},
		Changed: func() { noteMailChange(changes) },
	}.Watch(ctx)
}

func noteMailChange(changes chan<- struct{}) {
	select {
	case changes <- struct{}{}:
	default:
	}
}

func waitUnlessDone(ctx context.Context, duration time.Duration) bool {
	timer := time.NewTimer(duration)
	defer timer.Stop()
	select {
	case <-ctx.Done():
		return false
	case <-timer.C:
		return true
	}
}
