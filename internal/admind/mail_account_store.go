package admind

import (
	"context"
	"database/sql"
	"strings"

	"github.com/yeomyeonggeori/internkim/internal/mail"
)

func (service *Service) openMailDatabase(ctx context.Context) (*sql.DB, error) {
	return service.openStateDatabase(ctx, "mail", ensureMailSchema, sqliteDatabaseOptions{})
}

func ensureMailSchema(ctx context.Context, database *sql.DB) error {
	_, errorValue := database.ExecContext(ctx, `
CREATE TABLE IF NOT EXISTS mail_mailbox_cache (
	actor_email TEXT NOT NULL,
	name TEXT NOT NULL,
	display_name TEXT NOT NULL,
	unseen INTEGER NOT NULL,
	total INTEGER NOT NULL,
	updated_at TEXT NOT NULL,
	PRIMARY KEY(actor_email, name)
);
CREATE TABLE IF NOT EXISTS mail_mailbox_state (
	actor_email TEXT NOT NULL,
	mailbox TEXT NOT NULL,
	uid_validity INTEGER NOT NULL,
	updated_at TEXT NOT NULL,
	PRIMARY KEY(actor_email, mailbox)
);
CREATE TABLE IF NOT EXISTS mail_message_cache (
	actor_email TEXT NOT NULL,
	mailbox TEXT NOT NULL,
	uid INTEGER NOT NULL,
	subject TEXT NOT NULL,
	from_address TEXT NOT NULL,
	to_addresses TEXT NOT NULL,
	cc_addresses TEXT NOT NULL,
	date TEXT NOT NULL,
	preview TEXT NOT NULL,
	body TEXT NOT NULL,
	body_html TEXT NOT NULL,
	is_read INTEGER NOT NULL,
	detail_cached INTEGER NOT NULL DEFAULT 0,
	updated_at TEXT NOT NULL,
	PRIMARY KEY(actor_email, mailbox, uid)
)`)
	if errorValue != nil {
		return errorValue
	}
	if errorValue := ensureMailMessageDetailColumn(ctx, database); errorValue != nil {
		return errorValue
	}
	return mail.EnsureMessageListCacheSchema(ctx, database)
}

func ensureMailMessageDetailColumn(ctx context.Context, database *sql.DB) error {
	rows, errorValue := database.QueryContext(ctx, `PRAGMA table_info(mail_message_cache)`)
	if errorValue != nil {
		return errorValue
	}
	defer rows.Close()
	for rows.Next() {
		var cid int
		var name string
		var columnType string
		var notNull int
		var defaultValue sql.NullString
		var primaryKey int
		if errorValue := rows.Scan(&cid, &name, &columnType, &notNull, &defaultValue, &primaryKey); errorValue != nil {
			return errorValue
		}
		if strings.EqualFold(name, "detail_cached") {
			return nil
		}
	}
	if errorValue := rows.Err(); errorValue != nil {
		return errorValue
	}
	_, errorValue = database.ExecContext(ctx, `ALTER TABLE mail_message_cache ADD COLUMN detail_cached INTEGER NOT NULL DEFAULT 0`)
	return errorValue
}
