package companyhost

import (
	"context"
	"fmt"

	"github.com/jackc/pgx/v5"
)

type ChannelRename struct {
	ChannelID  string
	FormerName string
	Name       string
}

const listedNamesAwaitTheirIndex = `
SELECT to_regclass('channels') IS NOT NULL
   AND to_regclass('idx_channels_listed_name') IS NULL`

// block/buzz migration 0083_channels_listed_name_unique.sql refuses to build
// idx_channels_listed_name while two listed channels share a name, and
// scripts/maintenance/plan_duplicate_listed_channel_renames.sql there names
// which channel keeps the name and what the others become. channels.unlisted
// arrives with migration 0071.
const renameDuplicateListedChannels = `
WITH listed AS (
    SELECT id, community_id, name, archived_at, created_at
    FROM channels
    WHERE visibility = 'open'
      AND NOT coalesce((to_jsonb(channels) ->> 'unlisted')::boolean, false)
      AND channel_type IN ('stream', 'forum')
      AND deleted_at IS NULL
),
ranked AS (
    SELECT id, community_id, name,
        row_number() OVER (
            PARTITION BY community_id, lower(name)
            ORDER BY archived_at IS NOT NULL, created_at, id
        ) AS place
    FROM listed
),
stepping_aside AS (
    SELECT id, community_id, name,
        left(name, 246) || '-' || left(id::text, 8) AS short_name,
        left(name, 218) || '-' || id::text AS long_name
    FROM ranked
    WHERE place > 1
),
renamed AS (
    SELECT channel.id, channel.name,
        CASE WHEN EXISTS (
            SELECT 1 FROM listed other
            WHERE other.community_id = channel.community_id
              AND other.id <> channel.id
              AND lower(other.name) = lower(channel.short_name)
        ) OR EXISTS (
            SELECT 1 FROM stepping_aside sibling
            WHERE sibling.community_id = channel.community_id
              AND sibling.id <> channel.id
              AND lower(sibling.short_name) = lower(channel.short_name)
        )
        THEN channel.long_name
        ELSE channel.short_name
        END AS new_name
    FROM stepping_aside channel
)
UPDATE channels
SET name = renamed.new_name, updated_at = now()
FROM renamed
WHERE channels.id = renamed.id
RETURNING channels.id::text, renamed.name::text, renamed.new_name`

func GiveListedChannelsDistinctNames(ctx context.Context, databaseURL string) ([]ChannelRename, error) {
	connection, errorValue := pgx.Connect(ctx, databaseURL)
	if errorValue != nil {
		return nil, fmt.Errorf("reaching the messenger's database: %w", errorValue)
	}
	defer connection.Close(ctx)
	return giveListedChannelsDistinctNames(ctx, connection)
}

func giveListedChannelsDistinctNames(ctx context.Context, connection *pgx.Conn) ([]ChannelRename, error) {
	var isAwaitingTheIndex bool
	if errorValue := connection.QueryRow(ctx, listedNamesAwaitTheirIndex).Scan(&isAwaitingTheIndex); errorValue != nil {
		return nil, fmt.Errorf("reading whether the messenger's listed channel names have their index: %w", errorValue)
	}
	if !isAwaitingTheIndex {
		return nil, nil
	}
	rows, errorValue := connection.Query(ctx, renameDuplicateListedChannels)
	if errorValue != nil {
		return nil, fmt.Errorf("renaming listed channels that share a name: %w", errorValue)
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[ChannelRename])
}
