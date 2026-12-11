package walstream

import (
	"context"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5/pgconn"

	"github.com/yeomyeonggeori/internkim/internal/linesocket"
	"github.com/yeomyeonggeori/internkim/internal/runtime/blueclaw"
)

const cannotConnectNowCode = "57P03"

func DatabaseConnection(layout blueclaw.CompanyHostLayout) string {
	return fmt.Sprintf("host=%s port=%s user=%s dbname=postgres", layout.DatabaseSocketDirectory, layout.DatabasePort(), blueclaw.CompanyHostDatabaseUser)
}

func ReplicationConnection(layout blueclaw.CompanyHostLayout) string {
	return DatabaseConnection(layout) + " replication=true application_name=" + StandbyName
}

func databaseCouldCommit(ctx context.Context, layout blueclaw.CompanyHostLayout) bool {
	connection, errorValue := pgconn.Connect(ctx, DatabaseConnection(layout))
	if errorValue == nil {
		connection.Close(context.Background())
		return true
	}
	var databaseError *pgconn.PgError
	isStartingUp := errors.As(errorValue, &databaseError) && databaseError.Code == cannotConnectNowCode
	return !linesocket.NobodyListens(errorValue) && !isStartingUp
}
