package admind

import (
	"context"
	"database/sql"
	"strings"

	"github.com/yeomyeonggeori/internkim/internal/mail"
)

func (service *Service) openMailDatabase(ctx context.Context) (*sql.DB, error) {
	return service.openStateDatabase(ctx, "mail", ensureMailSchema)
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
	dmarc_passed_domain TEXT NOT NULL DEFAULT '',
	attachments TEXT NOT NULL DEFAULT '[]',
	has_attachments INTEGER NOT NULL DEFAULT 0,
	updated_at TEXT NOT NULL,
	PRIMARY KEY(actor_email, mailbox, uid)
)`)
	if errorValue != nil {
		return errorValue
	}
	if errorValue := ensureMailMessageCacheColumns(ctx, database); errorValue != nil {
		return errorValue
	}
	return mail.EnsureMessageListCacheSchema(ctx, database)
}

var mailMessageCacheColumnAdditions = []struct {
	column    string
	statement string
}{
	{"detail_cached", `ALTER TABLE mail_message_cache ADD COLUMN detail_cached INTEGER NOT NULL DEFAULT 0`},
	{"dmarc_passed_domain", `
ALTER TABLE mail_message_cache ADD COLUMN dmarc_passed_domain TEXT NOT NULL DEFAULT '';
UPDATE mail_message_cache SET detail_cached = 0`},
	{"attachments", `
ALTER TABLE mail_message_cache ADD COLUMN attachments TEXT NOT NULL DEFAULT '[]';
ALTER TABLE mail_message_cache ADD COLUMN has_attachments INTEGER NOT NULL DEFAULT 0;
UPDATE mail_message_cache SET detail_cached = 0`},
}

func ensureMailMessageCacheColumns(ctx context.Context, database *sql.DB) error {
	columnNames, errorValue := mailMessageCacheColumnNames(ctx, database)
	if errorValue != nil {
		return errorValue
	}
	for _, addition := range mailMessageCacheColumnAdditions {
		if columnNames[addition.column] {
			continue
		}
		if _, errorValue := database.ExecContext(ctx, addition.statement); errorValue != nil {
			return errorValue
		}
	}
	return nil
}

func mailMessageCacheColumnNames(ctx context.Context, database *sql.DB) (map[string]bool, error) {
	rows, errorValue := database.QueryContext(ctx, `PRAGMA table_info(mail_message_cache)`)
	if errorValue != nil {
		return nil, errorValue
	}
	defer rows.Close()
	columnNames := map[string]bool{}
	for rows.Next() {
		var cid int
		var name string
		var columnType string
		var notNull int
		var defaultValue sql.NullString
		var primaryKey int
		if errorValue := rows.Scan(&cid, &name, &columnType, &notNull, &defaultValue, &primaryKey); errorValue != nil {
			return nil, errorValue
		}
		columnNames[strings.ToLower(name)] = true
	}
	return columnNames, rows.Err()
}
