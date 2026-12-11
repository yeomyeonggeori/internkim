package mail

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/emersion/go-imap/v2"
	"github.com/emersion/go-imap/v2/imapclient"
)

const (
	defaultIMAPPoolIdleTTL    = 60 * time.Second
	defaultIMAPPoolMaxPerUser = 3
)

type pooledIMAPClient struct {
	client *imapclient.Client
	idleAt time.Time
}

type PooledBackend struct {
	standard          StandardBackend
	senderLogos       *SenderLogos
	mutex             sync.Mutex
	idle              map[string][]*pooledIMAPClient
	idleTTL           time.Duration
	maxIdlePerAccount int
}

func NewPooledBackend(senderLogos *SenderLogos) *PooledBackend {
	return &PooledBackend{
		senderLogos:       senderLogos,
		idle:              map[string][]*pooledIMAPClient{},
		idleTTL:           defaultIMAPPoolIdleTTL,
		maxIdlePerAccount: defaultIMAPPoolMaxPerUser,
	}
}

func (backend *PooledBackend) TestAccount(ctx context.Context, account Account) error {
	return backend.standard.TestAccount(ctx, account)
}

func (backend *PooledBackend) ListMailboxes(ctx context.Context, account Account) ([]MailboxResponse, error) {
	var mailboxes []MailboxResponse
	errorValue := backend.withIMAPClient(account, func(client *imapclient.Client) error {
		var listError error
		mailboxes, listError = listMailboxesWithClient(ctx, client)
		return listError
	})
	return mailboxes, errorValue
}

func (backend *PooledBackend) ListMessages(ctx context.Context, account Account, input MessageListRequest) (MessageListResponse, error) {
	var response MessageListResponse
	errorValue := backend.withIMAPClient(account, func(client *imapclient.Client) error {
		var listError error
		response, listError = listMessagesWithClient(client, input)
		return listError
	})
	return response, errorValue
}

func (backend *PooledBackend) ReadMessage(ctx context.Context, account Account, mailbox string, uid uint32) (MessageDetailResponse, error) {
	var response MessageDetailResponse
	errorValue := backend.withIMAPClient(account, func(client *imapclient.Client) error {
		var readError error
		response, readError = readMessageWithClient(client, mailbox, uid)
		return readError
	})
	if errorValue != nil {
		return MessageDetailResponse{}, errorValue
	}
	return backend.senderLogos.Attach(ctx, response), nil
}

func (backend *PooledBackend) SendMessage(ctx context.Context, account Account, input MessageSendRequest) (SendResult, error) {
	message, errorValue := createMessageDocument(account, input)
	if errorValue != nil {
		return SendResult{}, errorValue
	}
	if errorValue := backend.standard.SendSMTPMessage(account, message.recipients, message.document); errorValue != nil {
		return SendResult{}, errorValue
	}
	result := SendResult{Sent: true, MessageID: message.messageID}
	if strings.TrimSpace(account.SentMailbox) == "" {
		return result, nil
	}
	appendError := backend.withIMAPClient(account, func(client *imapclient.Client) error {
		return appendSentMessageWithClient(client, account.SentMailbox, message.document)
	})
	if appendError != nil {
		result.AppendWarning = appendError.Error()
		return result, nil
	}
	result.AppendedTo = account.SentMailbox
	return result, nil
}

func (backend *PooledBackend) MoveMessage(ctx context.Context, account Account, mailbox string, uid uint32, targetMailbox string) error {
	return backend.withIMAPClient(account, func(client *imapclient.Client) error {
		return moveMessageWithClient(client, mailbox, uid, targetMailbox)
	})
}

func (backend *PooledBackend) MarkMessage(ctx context.Context, account Account, mailbox string, uid uint32, input MessageMarkRequest) error {
	return backend.withIMAPClient(account, func(client *imapclient.Client) error {
		return markMessageWithClient(client, mailbox, uid, input)
	})
}

func (backend *PooledBackend) ReadAttachment(ctx context.Context, account Account, mailbox string, uid uint32, partID string) (AttachmentContent, error) {
	var content AttachmentContent
	errorValue := backend.withIMAPClient(account, func(client *imapclient.Client) error {
		var readError error
		content, readError = readAttachmentWithClient(client, mailbox, uid, partID)
		return readError
	})
	return content, errorValue
}

func (backend *PooledBackend) Close() {
	backend.mutex.Lock()
	idleByAccount := backend.idle
	backend.idle = map[string][]*pooledIMAPClient{}
	backend.mutex.Unlock()

	for _, entries := range idleByAccount {
		for _, entry := range entries {
			closeIMAPClient(entry.client)
		}
	}
}

func (backend *PooledBackend) withIMAPClient(account Account, operation func(*imapclient.Client) error) error {
	key := imapPoolKey(account)
	client, isReused, errorValue := backend.acquireIMAPClient(key, account)
	if errorValue != nil {
		return errorValue
	}
	errorValue = backend.runOnIMAPClient(key, client, operation)
	if !isReused || leavesSessionUsable(errorValue) {
		return errorValue
	}
	freshClient, dialError := backend.standard.openIMAPClient(account)
	if dialError != nil {
		return errorValue
	}
	return backend.runOnIMAPClient(key, freshClient, operation)
}

func (backend *PooledBackend) runOnIMAPClient(key string, client *imapclient.Client, operation func(*imapclient.Client) error) error {
	errorValue := operation(client)
	if leavesSessionUsable(errorValue) {
		backend.releaseIMAPClient(key, client)
		return errorValue
	}
	closeIMAPClient(client)
	return errorValue
}

func leavesSessionUsable(errorValue error) bool {
	var serverAnswer *imap.Error
	var refusal AttachmentRefusal
	return errorValue == nil || errors.As(errorValue, &serverAnswer) || errors.As(errorValue, &refusal)
}

func (backend *PooledBackend) acquireIMAPClient(key string, account Account) (*imapclient.Client, bool, error) {
	now := time.Now()
	for {
		entry := backend.popIdleClient(key, now)
		if entry == nil {
			break
		}
		if entry.client.Noop().Wait() == nil {
			return entry.client, true, nil
		}
		closeIMAPClient(entry.client)
	}
	client, errorValue := backend.standard.openIMAPClient(account)
	if errorValue != nil {
		return nil, false, errorValue
	}
	return client, false, nil
}

func (backend *PooledBackend) popIdleClient(key string, now time.Time) *pooledIMAPClient {
	backend.mutex.Lock()
	expired := backend.pruneExpiredLocked(now)
	entries := backend.idle[key]
	var selected *pooledIMAPClient
	if len(entries) > 0 {
		selected = entries[len(entries)-1]
		if len(entries) == 1 {
			delete(backend.idle, key)
		} else {
			backend.idle[key] = entries[:len(entries)-1]
		}
	}
	backend.mutex.Unlock()

	closeIMAPClientsInBackground(expired)
	return selected
}

func (backend *PooledBackend) releaseIMAPClient(key string, client *imapclient.Client) {
	if client == nil {
		return
	}
	now := time.Now()
	var evicted []*pooledIMAPClient

	backend.mutex.Lock()
	evicted = append(evicted, backend.pruneExpiredLocked(now)...)
	entries := append(backend.idle[key], &pooledIMAPClient{client: client, idleAt: now})
	for len(entries) > backend.maxIdlePerAccount {
		evicted = append(evicted, entries[0])
		entries = entries[1:]
	}
	backend.idle[key] = entries
	backend.mutex.Unlock()

	closeIMAPClientsInBackground(evicted)
	time.AfterFunc(backend.idleTTL, backend.closeExpiredIMAPClients)
}

func (backend *PooledBackend) closeExpiredIMAPClients() {
	backend.mutex.Lock()
	expired := backend.pruneExpiredLocked(time.Now())
	backend.mutex.Unlock()

	closeIMAPClientsInBackground(expired)
}

func closeIMAPClientsInBackground(entries []*pooledIMAPClient) {
	for _, entry := range entries {
		go closeIMAPClient(entry.client)
	}
}

func (backend *PooledBackend) pruneExpiredLocked(now time.Time) []*pooledIMAPClient {
	var expired []*pooledIMAPClient
	for key, entries := range backend.idle {
		kept := entries[:0]
		for _, entry := range entries {
			if now.Sub(entry.idleAt) >= backend.idleTTL {
				expired = append(expired, entry)
				continue
			}
			kept = append(kept, entry)
		}
		if len(kept) == 0 {
			delete(backend.idle, key)
		} else {
			backend.idle[key] = kept
		}
	}
	return expired
}

func imapPoolKey(account Account) string {
	digest := sha256.New()
	writePoolKeyPart(digest, strings.ToLower(strings.TrimSpace(account.IMAPHost)))
	writePoolKeyPart(digest, strconv.Itoa(account.IMAPPort))
	writePoolKeyPart(digest, strings.ToLower(strings.TrimSpace(account.IMAPSecurity)))
	writePoolKeyPart(digest, strings.TrimSpace(account.IMAPUsername))
	writePoolKeyPart(digest, account.IMAPPassword)
	return hex.EncodeToString(digest.Sum(nil))
}

func writePoolKeyPart(digest interface{ Write([]byte) (int, error) }, value string) {
	_, _ = digest.Write([]byte(value))
	_, _ = digest.Write([]byte{0})
}
