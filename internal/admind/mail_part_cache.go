package admind

import (
	"context"
	"strings"
	"sync"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/mail"
)

const (
	mailPartIdleLifetime = 30 * time.Second
	mailPartCapacity     = 2
)

type mailPartKey struct {
	actorEmail   string
	accountEmail string
	mailbox      string
	uid          uint32
	partID       string
}

type heldMailPart struct {
	key       mailPartKey
	part      mail.AttachmentPart
	expiresAt time.Time
}

type mailPartCache struct {
	mutex sync.Mutex
	held  []heldMailPart
}

func newMailPartKey(account mail.Account, mailbox string, uid uint32, partID string) mailPartKey {
	return mailPartKey{
		actorEmail:   strings.ToLower(strings.TrimSpace(account.ActorEmail)),
		accountEmail: strings.ToLower(strings.TrimSpace(account.Email)),
		mailbox:      mailbox,
		uid:          uid,
		partID:       partID,
	}
}

func (service *Service) readMailPart(ctx context.Context, account mail.Account, mailbox string, uid uint32, partID string) (mail.AttachmentPart, error) {
	key := newMailPartKey(account, mailbox, uid, partID)
	if part, isHeld := service.mailParts.read(key, time.Now()); isHeld {
		return part, nil
	}
	part, errorValue := service.mailBackend.ReadAttachment(ctx, account, mailbox, uid, partID)
	if errorValue != nil {
		return mail.AttachmentPart{}, errorValue
	}
	service.mailParts.keep(key, part, time.Now())
	return part, nil
}

func (cache *mailPartCache) read(key mailPartKey, now time.Time) (mail.AttachmentPart, bool) {
	cache.mutex.Lock()
	defer cache.mutex.Unlock()
	cache.dropExpired(now)
	for index := range cache.held {
		if cache.held[index].key == key {
			cache.held[index].expiresAt = now.Add(mailPartIdleLifetime)
			return cache.held[index].part, true
		}
	}
	return mail.AttachmentPart{}, false
}

func (cache *mailPartCache) keep(key mailPartKey, part mail.AttachmentPart, now time.Time) {
	cache.mutex.Lock()
	defer cache.mutex.Unlock()
	cache.dropExpired(now)
	if len(cache.held) >= mailPartCapacity {
		cache.held = cache.held[len(cache.held)-mailPartCapacity+1:]
	}
	cache.held = append(cache.held, heldMailPart{key: key, part: part, expiresAt: now.Add(mailPartIdleLifetime)})
}

func (cache *mailPartCache) dropExpired(now time.Time) {
	live := cache.held[:0]
	for _, held := range cache.held {
		if now.Before(held.expiresAt) {
			live = append(live, held)
		}
	}
	clear(cache.held[len(live):])
	cache.held = live
}
