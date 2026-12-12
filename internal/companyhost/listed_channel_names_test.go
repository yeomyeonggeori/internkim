package companyhost

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"net/url"
	"os"
	"testing"

	"github.com/jackc/pgx/v5"
)

const channelsAsTheRelayMadeThem = `
CREATE TYPE channel_type AS ENUM ('stream', 'forum', 'dm', 'workflow');
CREATE TYPE channel_visibility AS ENUM ('open', 'private');
CREATE TABLE channels (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    community_id UUID NOT NULL,
    name         VARCHAR(255) NOT NULL,
    channel_type channel_type NOT NULL DEFAULT 'stream',
    visibility   channel_visibility NOT NULL DEFAULT 'open',
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    archived_at  TIMESTAMPTZ,
    deleted_at   TIMESTAMPTZ
)`

const unlistedAsMigration0071AddedIt = `ALTER TABLE channels ADD COLUMN unlisted BOOLEAN NOT NULL DEFAULT FALSE`

const indexAsMigration0083BuildsIt = `
CREATE UNIQUE INDEX idx_channels_listed_name
    ON channels (community_id, lower(name))
    WHERE visibility = 'open' AND NOT unlisted
      AND channel_type IN ('stream', 'forum') AND deleted_at IS NULL`

const (
	firstCommunity  = "00000000-0000-4000-8000-00000000c001"
	secondCommunity = "00000000-0000-4000-8000-00000000c002"
)

type plantedChannel struct {
	id, community, name, channelType, visibility string
	hoursAgo                                     int
	isArchived, isDeleted, isUnlisted            bool
}

func TestListedChannelsSharingANameLeaveItToTheOldestUnarchivedOne(t *testing.T) {
	connection := messengerDatabaseFor(t, true)
	planted := plant(t, connection,
		plantedChannel{id: "a1000000-0000-4000-8000-000000000001", community: firstCommunity, name: "general", hoursAgo: 30, isArchived: true},
		plantedChannel{id: "a2000000-0000-4000-8000-000000000002", community: firstCommunity, name: "General", hoursAgo: 20},
		plantedChannel{id: "a3000000-0000-4000-8000-000000000003", community: firstCommunity, name: "general", hoursAgo: 10},
		plantedChannel{id: "a4000000-0000-4000-8000-000000000004", community: firstCommunity, name: "general", hoursAgo: 40, visibility: "private"},
		plantedChannel{id: "a5000000-0000-4000-8000-000000000005", community: firstCommunity, name: "general", hoursAgo: 40, channelType: "dm"},
		plantedChannel{id: "a6000000-0000-4000-8000-000000000006", community: firstCommunity, name: "general", hoursAgo: 40, isDeleted: true},
		plantedChannel{id: "a7000000-0000-4000-8000-000000000007", community: firstCommunity, name: "general", hoursAgo: 40, isUnlisted: true},
		plantedChannel{id: "a8000000-0000-4000-8000-000000000008", community: secondCommunity, name: "general", hoursAgo: 50},
		plantedChannel{id: "a9000000-0000-4000-8000-000000000009", community: firstCommunity, name: "general-a3000000", hoursAgo: 5},
	)

	renames := mustGiveDistinctNames(t, connection)

	assertNames(t, connection, map[string]string{
		planted[0]: "general-a1000000",
		planted[1]: "General",
		planted[2]: "general-a3000000-0000-4000-8000-000000000003",
		planted[3]: "general", planted[4]: "general", planted[5]: "general", planted[6]: "general", planted[7]: "general",
		planted[8]: "general-a3000000",
	})
	if len(renames) != 2 {
		t.Fatalf("reported %d renames, wanted the two it made: %+v", len(renames), renames)
	}
	mustExec(t, connection, indexAsMigration0083BuildsIt)
}

func TestListedChannelsWhoseIDsBeginAlikeEachTakeTheirWholeID(t *testing.T) {
	connection := messengerDatabaseFor(t, true)
	planted := plant(t, connection,
		plantedChannel{id: "b1000000-0000-4000-8000-000000000001", community: firstCommunity, name: "notes", hoursAgo: 30},
		plantedChannel{id: "b1000000-0000-4000-8000-000000000002", community: firstCommunity, name: "notes", hoursAgo: 20},
		plantedChannel{id: "b1000000-0000-4000-8000-000000000003", community: firstCommunity, name: "notes", hoursAgo: 10},
	)

	mustGiveDistinctNames(t, connection)

	assertNames(t, connection, map[string]string{
		planted[0]: "notes",
		planted[1]: "notes-b1000000-0000-4000-8000-000000000002",
		planted[2]: "notes-b1000000-0000-4000-8000-000000000003",
	})
	mustExec(t, connection, indexAsMigration0083BuildsIt)
}

func TestARelayDatabaseFromBeforeUnlistedChannelsIsRenamedToo(t *testing.T) {
	connection := messengerDatabaseFor(t, false)
	planted := plant(t, connection,
		plantedChannel{id: "c1000000-0000-4000-8000-000000000001", community: firstCommunity, name: "테스트1", hoursAgo: 20, isArchived: true},
		plantedChannel{id: "c2000000-0000-4000-8000-000000000002", community: firstCommunity, name: "테스트1", hoursAgo: 10, isArchived: true},
	)

	mustGiveDistinctNames(t, connection)

	assertNames(t, connection, map[string]string{planted[0]: "테스트1", planted[1]: "테스트1-c2000000"})
	mustExec(t, connection, unlistedAsMigration0071AddedIt)
	mustExec(t, connection, indexAsMigration0083BuildsIt)
}

func TestADatabaseTheRelayHasNotMadeYetIsLeftAlone(t *testing.T) {
	connection := scratchDatabaseFor(t)

	if renames := mustGiveDistinctNames(t, connection); len(renames) != 0 {
		t.Fatalf("renamed %+v in a database that holds no channels", renames)
	}
}

func TestNothingIsRenamedOnceTheIndexStands(t *testing.T) {
	connection := messengerDatabaseFor(t, true)
	mustExec(t, connection, indexAsMigration0083BuildsIt)
	mustExec(t, connection, "ALTER TABLE channels RENAME COLUMN name TO title")

	if renames := mustGiveDistinctNames(t, connection); len(renames) != 0 {
		t.Fatalf("renamed %+v once the index stood", renames)
	}
}

func messengerDatabaseFor(t *testing.T, hasUnlistedChannels bool) *pgx.Conn {
	t.Helper()
	connection := scratchDatabaseFor(t)
	mustExec(t, connection, channelsAsTheRelayMadeThem)
	if hasUnlistedChannels {
		mustExec(t, connection, unlistedAsMigration0071AddedIt)
	}
	return connection
}

func scratchDatabaseFor(t *testing.T) *pgx.Conn {
	t.Helper()
	connectionString := os.Getenv("SUPABASE_DB_URL")
	if connectionString == "" {
		t.Skip("runs in tools/verify's plane group, which exports SUPABASE_DB_URL for the local plane's database")
	}
	parsed, errorValue := url.Parse(connectionString)
	if errorValue != nil {
		t.Fatalf("parse SUPABASE_DB_URL: %v", errorValue)
	}
	query := parsed.Query()
	if query.Get("sslmode") == "" {
		query.Set("sslmode", "disable")
	}
	schema := "listed_channel_names_" + randomSuffix(t)
	query.Set("search_path", schema)
	parsed.RawQuery = query.Encode()
	ctx := context.Background()
	connection, errorValue := pgx.Connect(ctx, parsed.String())
	if errorValue != nil {
		t.Fatalf("connect to the local plane's database: %v", errorValue)
	}
	t.Cleanup(func() {
		mustExec(t, connection, "DROP SCHEMA "+schema+" CASCADE")
		connection.Close(ctx)
	})
	mustExec(t, connection, "CREATE SCHEMA "+schema)
	return connection
}

func plant(t *testing.T, connection *pgx.Conn, channels ...plantedChannel) []string {
	t.Helper()
	identifiers := make([]string, 0, len(channels))
	for _, channel := range channels {
		mustExec(t, connection, `
INSERT INTO channels (id, community_id, name, channel_type, visibility, created_at, archived_at, deleted_at)
VALUES ($1, $2, $3, coalesce(nullif($4, ''), 'stream')::channel_type, coalesce(nullif($5, ''), 'open')::channel_visibility,
        now() - make_interval(hours => $6), CASE WHEN $7 THEN now() END, CASE WHEN $8 THEN now() END)`,
			channel.id, channel.community, channel.name, channel.channelType, channel.visibility, channel.hoursAgo, channel.isArchived, channel.isDeleted)
		if channel.isUnlisted {
			mustExec(t, connection, "UPDATE channels SET unlisted = true WHERE id = $1", channel.id)
		}
		identifiers = append(identifiers, channel.id)
	}
	return identifiers
}

func mustGiveDistinctNames(t *testing.T, connection *pgx.Conn) []ChannelRename {
	t.Helper()
	renames, errorValue := giveListedChannelsDistinctNames(context.Background(), connection)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	return renames
}

func assertNames(t *testing.T, connection *pgx.Conn, wanted map[string]string) {
	t.Helper()
	for identifier, name := range wanted {
		var held string
		if errorValue := connection.QueryRow(context.Background(), "SELECT name FROM channels WHERE id = $1", identifier).Scan(&held); errorValue != nil {
			t.Fatal(errorValue)
		}
		if held != name {
			t.Errorf("channel %s is named %q, wanted %q", identifier, held, name)
		}
	}
}

func mustExec(t *testing.T, connection *pgx.Conn, statement string, arguments ...any) {
	t.Helper()
	if _, errorValue := connection.Exec(context.Background(), statement, arguments...); errorValue != nil {
		t.Fatalf("%s: %v", statement, errorValue)
	}
}

func randomSuffix(t *testing.T) string {
	t.Helper()
	bytes := make([]byte, 6)
	if _, errorValue := rand.Read(bytes); errorValue != nil {
		t.Fatal(errorValue)
	}
	return hex.EncodeToString(bytes)
}
