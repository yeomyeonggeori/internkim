package companyhost

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
)

type ClosedPartition struct {
	Name  string
	From  time.Time
	Until time.Time
}

const (
	messagesTable            = "events"
	catchAllPartition        = "events_p_future"
	partitionTransactionPace = `SET LOCAL lock_timeout = '5s'; SET LOCAL timezone = 'UTC'`
)

const catchAllStart = `
SELECT substring(pg_get_expr(child.relpartbound, child.oid) FROM 'FROM \(''([^'']+)''\) TO \(MAXVALUE\)')::timestamptz
FROM pg_inherits edge
JOIN pg_class child ON child.oid = edge.inhrelid
WHERE edge.inhparent = to_regclass('` + messagesTable + `') AND child.oid = to_regclass('` + catchAllPartition + `')`

const isCatchAllFilled = `SELECT EXISTS (SELECT 1 FROM ` + catchAllPartition + `)`

const monthAfterTheNewestMessage = `
SELECT date_trunc('month', greatest(max(created_at), now())) + interval '1 month' FROM ` + catchAllPartition

// block/buzz's partition manager (crates/buzz-db/src/store/partition/maintenance.rs)
// makes months ahead only while events_p_future is empty, and migration 0001
// opens that partition at 2026-07-01: block/buzz#4033.
func CloseTheFilledCatchAllPartition(ctx context.Context, databaseURL string) (*ClosedPartition, error) {
	connection, errorValue := pgx.Connect(ctx, databaseURL)
	if errorValue != nil {
		return nil, fmt.Errorf("reaching the messenger's database: %w", errorValue)
	}
	defer connection.Close(ctx)
	return closeTheFilledCatchAllPartition(ctx, connection)
}

func closeTheFilledCatchAllPartition(ctx context.Context, connection *pgx.Conn) (*ClosedPartition, error) {
	var closed *ClosedPartition
	errorValue := pgx.BeginFunc(ctx, connection, func(transaction pgx.Tx) error {
		if _, errorValue := transaction.Exec(ctx, partitionTransactionPace); errorValue != nil {
			return errorValue
		}
		start, errorValue := startOfTheFilledCatchAll(ctx, transaction)
		if errorValue != nil || start == nil {
			return errorValue
		}
		closed, errorValue = closeCatchAllFrom(ctx, transaction, *start)
		return errorValue
	})
	if errorValue != nil {
		return nil, fmt.Errorf("closing the messenger's filled %s partition: %w", catchAllPartition, errorValue)
	}
	return closed, nil
}

func startOfTheFilledCatchAll(ctx context.Context, transaction pgx.Tx) (*time.Time, error) {
	var start *time.Time
	errorValue := transaction.QueryRow(ctx, catchAllStart).Scan(&start)
	if errors.Is(errorValue, pgx.ErrNoRows) {
		return nil, nil
	}
	if errorValue != nil || start == nil {
		return nil, errorValue
	}
	var isFilled bool
	if errorValue := transaction.QueryRow(ctx, isCatchAllFilled).Scan(&isFilled); errorValue != nil || !isFilled {
		return nil, errorValue
	}
	return start, nil
}

func closeCatchAllFrom(ctx context.Context, transaction pgx.Tx, start time.Time) (*ClosedPartition, error) {
	if _, errorValue := transaction.Exec(ctx, "LOCK TABLE "+messagesTable+" IN ACCESS EXCLUSIVE MODE"); errorValue != nil {
		return nil, errorValue
	}
	var until time.Time
	if errorValue := transaction.QueryRow(ctx, monthAfterTheNewestMessage).Scan(&until); errorValue != nil {
		return nil, errorValue
	}
	closed := ClosedPartition{Name: closedPartitionName(start.UTC(), until.UTC()), From: start.UTC(), Until: until.UTC()}
	for _, statement := range closingStatements(closed) {
		if _, errorValue := transaction.Exec(ctx, statement); errorValue != nil {
			return nil, fmt.Errorf("%s: %w", statement, errorValue)
		}
	}
	return &closed, nil
}

func closingStatements(closed ClosedPartition) []string {
	from, until := closed.From.Format(time.RFC3339), closed.Until.Format(time.RFC3339)
	return []string{
		fmt.Sprintf("ALTER TABLE %s DETACH PARTITION %s", messagesTable, catchAllPartition),
		fmt.Sprintf("ALTER TABLE %s RENAME TO %s", catchAllPartition, closed.Name),
		fmt.Sprintf("ALTER TABLE %s ATTACH PARTITION %s FOR VALUES FROM ('%s') TO ('%s')", messagesTable, closed.Name, from, until),
		fmt.Sprintf("CREATE TABLE %s PARTITION OF %s FOR VALUES FROM ('%s') TO (MAXVALUE)", catchAllPartition, messagesTable, until),
	}
}

// The manager reads events_pYYYY_MM as exactly that one month and any other
// name as a range somebody closed by hand (classify_child in partition.rs).
func closedPartitionName(start time.Time, until time.Time) string {
	first, last := start.Format("2006_01"), until.AddDate(0, -1, 0).Format("2006_01")
	if first == last {
		return messagesTable + "_p" + first
	}
	return messagesTable + "_p" + first + "_to_" + last
}
