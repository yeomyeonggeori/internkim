package admind

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/mail"
)

func (service *Service) saveCachedMailMessages(ctx context.Context, actorEmail string, input mail.MessageListRequest, result mail.MessageListResponse) error {
	database, errorValue := service.openMailDatabase(ctx)
	if errorValue != nil {
		return errorValue
	}
	defer database.Close()
	transaction, errorValue := database.BeginTx(ctx, nil)
	if errorValue != nil {
		return errorValue
	}
	normalizedActorEmail := strings.ToLower(strings.TrimSpace(actorEmail))
	mailbox := strings.TrimSpace(input.Mailbox)
	query := strings.TrimSpace(input.Query)
	unreadOnly := boolInteger(input.UnreadOnly)
	updatedAt := time.Now().UTC().Format(time.RFC3339Nano)
	if result.UIDValidity != 0 {
		if errorValue := syncMailboxUIDValidity(ctx, transaction, normalizedActorEmail, mailbox, result.UIDValidity, updatedAt); errorValue != nil {
			return rollbackMailCacheTransaction(transaction, errorValue)
		}
	}
	_, errorValue = transaction.ExecContext(ctx, `
	INSERT INTO mail_message_list_cache(actor_email, mailbox, query, unread_only, before_uid, page_limit, next_cursor, updated_at)
	VALUES(?, ?, ?, ?, ?, ?, ?, ?)
	ON CONFLICT(actor_email, mailbox, query, unread_only, before_uid, page_limit) DO UPDATE SET
		next_cursor = excluded.next_cursor,
		updated_at = excluded.updated_at`,
		normalizedActorEmail,
		mailbox,
		query,
		unreadOnly,
		input.BeforeUID,
		input.Limit,
		result.NextCursor,
		updatedAt,
	)
	if errorValue != nil {
		return rollbackMailCacheTransaction(transaction, errorValue)
	}
	if _, errorValue = transaction.ExecContext(ctx, `
	DELETE FROM mail_message_list_cache_item
	WHERE actor_email = ? AND mailbox = ? AND query = ? AND unread_only = ? AND before_uid = ? AND page_limit = ?`, normalizedActorEmail, mailbox, query, unreadOnly, input.BeforeUID, input.Limit); errorValue != nil {
		return rollbackMailCacheTransaction(transaction, errorValue)
	}
	position := 0
	for _, message := range result.Messages {
		if strings.TrimSpace(message.Mailbox) == "" || message.UID == 0 {
			continue
		}
		_, errorValue = transaction.ExecContext(ctx, `
INSERT INTO mail_message_cache(actor_email, mailbox, uid, subject, from_address, to_addresses, cc_addresses, date, preview, body, body_html, is_read, has_attachments, updated_at)
VALUES(?, ?, ?, ?, ?, '', '', ?, ?, '', '', ?, ?, ?)
ON CONFLICT(actor_email, mailbox, uid) DO UPDATE SET
	subject = excluded.subject,
	from_address = excluded.from_address,
	date = excluded.date,
	preview = excluded.preview,
	is_read = excluded.is_read,
	has_attachments = excluded.has_attachments,
	updated_at = excluded.updated_at`,
			normalizedActorEmail,
			strings.TrimSpace(message.Mailbox),
			message.UID,
			message.Subject,
			message.From,
			message.Date,
			message.Preview,
			boolInteger(message.IsRead),
			boolInteger(message.HasAttachments),
			updatedAt,
		)
		if errorValue != nil {
			return rollbackMailCacheTransaction(transaction, errorValue)
		}
		_, errorValue = transaction.ExecContext(ctx, `
		INSERT INTO mail_message_list_cache_item(actor_email, mailbox, query, unread_only, before_uid, page_limit, uid, position, updated_at)
		VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			normalizedActorEmail,
			mailbox,
			query,
			unreadOnly,
			input.BeforeUID,
			input.Limit,
			message.UID,
			position,
			updatedAt,
		)
		if errorValue != nil {
			return rollbackMailCacheTransaction(transaction, errorValue)
		}
		position++
	}
	return transaction.Commit()
}

func syncMailboxUIDValidity(ctx context.Context, transaction *sql.Tx, actorEmail string, mailbox string, uidValidity uint32, updatedAt string) error {
	var storedUIDValidity uint32
	errorValue := transaction.QueryRowContext(ctx, `
SELECT uid_validity FROM mail_mailbox_state
WHERE actor_email = ? AND mailbox = ?`, actorEmail, mailbox).Scan(&storedUIDValidity)
	if errorValue != nil && !errors.Is(errorValue, sql.ErrNoRows) {
		return errorValue
	}
	if errorValue == nil && storedUIDValidity != 0 && storedUIDValidity != uidValidity {
		if _, deleteError := transaction.ExecContext(ctx, `DELETE FROM mail_message_list_cache_item WHERE actor_email = ? AND mailbox = ?`, actorEmail, mailbox); deleteError != nil {
			return deleteError
		}
		if _, deleteError := transaction.ExecContext(ctx, `DELETE FROM mail_message_list_cache WHERE actor_email = ? AND mailbox = ?`, actorEmail, mailbox); deleteError != nil {
			return deleteError
		}
		if _, deleteError := transaction.ExecContext(ctx, `DELETE FROM mail_message_cache WHERE actor_email = ? AND mailbox = ?`, actorEmail, mailbox); deleteError != nil {
			return deleteError
		}
	}
	_, errorValue = transaction.ExecContext(ctx, `
INSERT INTO mail_mailbox_state(actor_email, mailbox, uid_validity, updated_at)
VALUES(?, ?, ?, ?)
ON CONFLICT(actor_email, mailbox) DO UPDATE SET
	uid_validity = excluded.uid_validity,
	updated_at = excluded.updated_at`, actorEmail, mailbox, uidValidity, updatedAt)
	return errorValue
}
