package admind

import (
	"context"
	"database/sql"
	"net/url"
	"os"
	"path/filepath"
	"sync"

	_ "modernc.org/sqlite"
)

type adminDatabaseSchemas struct {
	mutex sync.Mutex
	ready map[string]bool
}

func newAdminDatabaseSchemas() *adminDatabaseSchemas {
	return &adminDatabaseSchemas{ready: map[string]bool{}}
}

func openSQLiteDatabase(ctx context.Context, databasePath string) (*sql.DB, error) {
	if errorValue := os.MkdirAll(filepath.Dir(databasePath), 0o700); errorValue != nil {
		return nil, errorValue
	}
	database, errorValue := sql.Open("sqlite", sqliteDatabaseDSN(databasePath))
	if errorValue != nil {
		return nil, errorValue
	}
	database.SetMaxOpenConns(1)
	database.SetMaxIdleConns(1)
	if errorValue := database.PingContext(ctx); errorValue != nil {
		_ = database.Close()
		return nil, errorValue
	}
	return database, nil
}

func sqliteDatabaseDSN(databasePath string) string {
	query := url.Values{}
	query.Add("_pragma", "journal_mode(WAL)")
	query.Add("_pragma", "busy_timeout(5000)")
	query.Add("_pragma", "foreign_keys(on)")
	databaseURL := url.URL{Scheme: "file", Path: databasePath, RawQuery: query.Encode(), OmitHost: true}
	return databaseURL.String()
}

func (service *Service) ensureSQLiteSchema(ctx context.Context, schemaName string, database *sql.DB, ensureSchema func(context.Context, *sql.DB) error) error {
	schemas := service.databaseSchemaState()
	schemas.mutex.Lock()
	defer schemas.mutex.Unlock()
	if schemas.ready[schemaName] {
		return nil
	}
	if errorValue := ensureSchema(ctx, database); errorValue != nil {
		return errorValue
	}
	schemas.ready[schemaName] = true
	return nil
}

func (service *Service) databaseSchemaState() *adminDatabaseSchemas {
	if service.databaseSchemas != nil {
		return service.databaseSchemas
	}
	service.databaseSchemas = newAdminDatabaseSchemas()
	return service.databaseSchemas
}
