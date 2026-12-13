package companyhost

import (
	"context"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
)

const messagesAsMigration0001LaysThemOut = `
CREATE TABLE communities (id INT PRIMARY KEY);
INSERT INTO communities VALUES (1);
CREATE TABLE events (
    community_id INT NOT NULL REFERENCES communities (id),
    id           TEXT NOT NULL,
    created_at   TIMESTAMPTZ NOT NULL,
    content      TEXT NOT NULL,
    search_tsv   TSVECTOR GENERATED ALWAYS AS (to_tsvector('simple', content)) STORED,
    PRIMARY KEY (community_id, created_at, id)
) PARTITION BY RANGE (created_at);
CREATE INDEX idx_events_search_tsv ON events USING GIN (search_tsv);
CREATE FUNCTION keep_row() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN RETURN NEW; END';
CREATE TRIGGER each_message BEFORE INSERT ON events FOR EACH ROW EXECUTE FUNCTION keep_row();
CREATE TABLE events_p2026_06 PARTITION OF events FOR VALUES FROM ('2026-06-01 00:00:00+00') TO ('2026-07-01 00:00:00+00');
CREATE TABLE events_p_future PARTITION OF events FOR VALUES FROM ('2026-07-01 00:00:00+00') TO (MAXVALUE)`

func TestAFilledCatchAllIsClosedWithItsMessagesInPlace(t *testing.T) {
	connection := messagesDatabaseFor(t)
	mustExec(t, connection, "INSERT INTO events VALUES (1, 'june', '2026-06-20 00:00:00+00', 'a'), (1, 'july', '2026-07-01 00:00:00+00', 'b'), (1, 'now', now(), 'c')")
	fileBefore := textOf(t, connection, "SELECT pg_relation_filenode('events_p_future')::text")

	closed := mustCloseTheCatchAll(t, connection)

	nextMonth := startOfNextMonth()
	if closed == nil || !closed.From.Equal(time.Date(2026, 7, 1, 0, 0, 0, 0, time.UTC)) || !closed.Until.Equal(nextMonth) {
		t.Fatalf("closed %+v, wanted July 2026 until %s", closed, nextMonth)
	}
	assertText(t, connection, "SELECT string_agg(id, ',' ORDER BY created_at) FROM events", "june,july,now")
	assertText(t, connection, "SELECT string_agg(id, ',' ORDER BY created_at) FROM "+closed.Name, "july,now")
	assertText(t, connection, "SELECT pg_relation_filenode('"+closed.Name+"')::text", fileBefore)
	assertText(t, connection, "SELECT count(*)::text FROM events_p_future", "0")
	assertText(t, connection, `SELECT count(*)::text FROM pg_trigger WHERE tgname = 'each_message'`, "4")
	assertText(t, connection, "SELECT count(*)::text FROM pg_constraint WHERE contype = 'f' AND conrelid = '"+closed.Name+"'::regclass", "1")

	mustExec(t, connection, "INSERT INTO events VALUES (1, 'next month', $1, 'd')", nextMonth)
	assertText(t, connection, "SELECT string_agg(id, ',') FROM events_p_future", "next month")
}

func TestAnEmptyCatchAllIsLeftToTheRelay(t *testing.T) {
	connection := messagesDatabaseFor(t)
	mustExec(t, connection, "INSERT INTO events VALUES (1, 'now', now(), 'c')")
	mustCloseTheCatchAll(t, connection)
	layout := layoutOfMessages(t, connection)

	if closed := mustCloseTheCatchAll(t, connection); closed != nil {
		t.Fatalf("closed %+v though nothing was in the catch-all", closed)
	}
	assertText(t, connection, layoutQuery, layout)
}

func TestAMessengerDatabaseWithoutMessagesYetIsLeftAlone(t *testing.T) {
	if closed := mustCloseTheCatchAll(t, scratchDatabaseFor(t)); closed != nil {
		t.Fatalf("closed %+v in a database the relay has not made", closed)
	}
}

func TestACatchAllThatCannotBeClosedStaysAsItWas(t *testing.T) {
	connection := messagesDatabaseFor(t)
	mustExec(t, connection, "INSERT INTO events VALUES (1, 'now', now(), 'c')")
	mustExec(t, connection, "CREATE TABLE "+closedPartitionName(time.Date(2026, 7, 1, 0, 0, 0, 0, time.UTC), startOfNextMonth())+" (id INT)")
	layout := layoutOfMessages(t, connection)

	if _, errorValue := closeTheFilledCatchAllPartition(context.Background(), connection); errorValue == nil {
		t.Fatal("reported no failure though the name it needs is taken")
	}
	assertText(t, connection, layoutQuery, layout)
	assertText(t, connection, "SELECT id FROM events_p_future", "now")
}

func TestAClosedPartitionOfOneMonthTakesThatMonthsName(t *testing.T) {
	month := func(number time.Month) time.Time { return time.Date(2026, number, 1, 0, 0, 0, 0, time.UTC) }
	for _, wanted := range []struct {
		until time.Time
		name  string
	}{{month(8), "events_p2026_07"}, {month(13), "events_p2026_07_to_2026_12"}} {
		if name := closedPartitionName(month(7), wanted.until); name != wanted.name {
			t.Errorf("named it %s, wanted %s", name, wanted.name)
		}
	}
}

const layoutQuery = `
SELECT string_agg(child.relname || ' ' || pg_get_expr(child.relpartbound, child.oid), '; ' ORDER BY child.relname)
FROM pg_inherits edge JOIN pg_class child ON child.oid = edge.inhrelid WHERE edge.inhparent = 'events'::regclass`

func messagesDatabaseFor(t *testing.T) *pgx.Conn {
	t.Helper()
	connection := scratchDatabaseFor(t)
	mustExec(t, connection, messagesAsMigration0001LaysThemOut)
	return connection
}

func mustCloseTheCatchAll(t *testing.T, connection *pgx.Conn) *ClosedPartition {
	t.Helper()
	closed, errorValue := closeTheFilledCatchAllPartition(context.Background(), connection)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	return closed
}

func startOfNextMonth() time.Time {
	now := time.Now().UTC()
	return time.Date(now.Year(), now.Month()+1, 1, 0, 0, 0, 0, time.UTC)
}

func layoutOfMessages(t *testing.T, connection *pgx.Conn) string {
	t.Helper()
	return textOf(t, connection, layoutQuery)
}

func textOf(t *testing.T, connection *pgx.Conn, query string) string {
	t.Helper()
	var held string
	if errorValue := connection.QueryRow(context.Background(), query).Scan(&held); errorValue != nil {
		t.Fatalf("%s: %v", query, errorValue)
	}
	return held
}

func assertText(t *testing.T, connection *pgx.Conn, query string, wanted string) {
	t.Helper()
	if held := textOf(t, connection, query); held != wanted {
		t.Errorf("%s answers %q, wanted %q", query, held, wanted)
	}
}
