package admind

import (
	"context"
	"database/sql"
	"path/filepath"
	"testing"
)

func TestEveryPooledConnectionCarriesTheSQLiteSettings(t *testing.T) {
	ctx := context.Background()
	database, errorValue := openSQLiteDatabase(ctx, filepath.Join(t.TempDir(), "state.sqlite"))
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	defer database.Close()
	database.SetMaxOpenConns(3)
	database.SetMaxIdleConns(3)

	connections := make([]*sql.Conn, 3)
	for index := range connections {
		connection, errorValue := database.Conn(ctx)
		if errorValue != nil {
			t.Fatal(errorValue)
		}
		defer connection.Close()
		connections[index] = connection
	}
	expectedSettings := map[string]string{
		"journal_mode": "wal",
		"busy_timeout": "5000",
		"foreign_keys": "1",
	}
	for index, connection := range connections {
		for setting, expected := range expectedSettings {
			var value string
			if errorValue := connection.QueryRowContext(ctx, "PRAGMA "+setting).Scan(&value); errorValue != nil {
				t.Fatal(errorValue)
			}
			if value != expected {
				t.Fatalf("connection %d: %s = %q, want %q", index, setting, value, expected)
			}
		}
	}
}
