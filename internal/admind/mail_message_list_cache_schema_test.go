package admind

import (
	"context"
	"database/sql"
	"os"
	"path/filepath"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/mail"
)

func TestMailListCacheFromBeforeTheReadFilterIsRebuilt(t *testing.T) {
	databasePath := filepath.Join(t.TempDir(), "mail.sqlite")
	if errorValue := os.MkdirAll(filepath.Dir(databasePath), 0o700); errorValue != nil {
		t.Fatal(errorValue)
	}
	database, errorValue := sql.Open("sqlite", sqliteDatabaseDSN(databasePath))
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	defer database.Close()
	if _, errorValue := database.ExecContext(context.Background(), `
CREATE TABLE mail_message_list_cache (
	actor_email TEXT NOT NULL, mailbox TEXT NOT NULL, query TEXT NOT NULL,
	before_uid INTEGER NOT NULL, page_limit INTEGER NOT NULL, next_cursor TEXT NOT NULL, updated_at TEXT NOT NULL,
	PRIMARY KEY(actor_email, mailbox, query, before_uid, page_limit));
CREATE TABLE mail_message_list_cache_item (
	actor_email TEXT NOT NULL, mailbox TEXT NOT NULL, query TEXT NOT NULL,
	before_uid INTEGER NOT NULL, page_limit INTEGER NOT NULL, uid INTEGER NOT NULL, position INTEGER NOT NULL, updated_at TEXT NOT NULL,
	PRIMARY KEY(actor_email, mailbox, query, before_uid, page_limit, uid));
INSERT INTO mail_message_list_cache VALUES ('admin@example.com', 'INBOX', '', 0, 15, '', '2026-01-01T00:00:00Z');`); errorValue != nil {
		t.Fatal(errorValue)
	}

	if errorValue := mail.EnsureMessageListCacheSchema(context.Background(), database); errorValue != nil {
		t.Fatal(errorValue)
	}

	var keptRows int
	if errorValue := database.QueryRowContext(context.Background(), `SELECT count(*) FROM mail_message_list_cache WHERE unread_only = 0`).Scan(&keptRows); errorValue != nil {
		t.Fatalf("the rebuilt list cache has no unread_only column: %v", errorValue)
	}
	if keptRows != 0 {
		t.Fatalf("kept %d rows saved without a read filter", keptRows)
	}
}
