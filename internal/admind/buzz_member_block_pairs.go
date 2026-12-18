package admind

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/hex"
	"fmt"
	"log/slog"
	"strings"

	"github.com/lib/pq"

	"github.com/yeomyeonggeori/internkim/internal/centralplane"
)

const buzzPublicKeyBytes = 32

type relayBlockedPair struct {
	firstKey  []byte
	secondKey []byte
}

// copyMemberBlockPairsToTheRelay makes internkim.member_block_pair in the
// relay's database hold exactly the company's current blocks, which the relay
// reads to refuse a write between the two people of a direct conversation.
// The record's member_block stays the one source of truth; this table is a
// copy rewritten whole.
//
// Trigger: every directory pass, so at start, on the company's
// directory.changed notice, and on the directory's own sweep.
// Blast radius: that one table in the relay's database; a failed read or
// write leaves the rows it had and logs a warning.
// Off: a company without blocks has an empty table, and the relay then
// blocks nothing.
//
// The relay and admind connect as the same role from the same
// buzz-database.env, so the relay reads what admind creates without a grant.
func (service *Service) copyMemberBlockPairsToTheRelay(ctx context.Context) {
	client := service.centralPlane()
	if client == nil {
		return
	}
	if errorValue := service.copyMemberBlockPairsFrom(ctx, client); errorValue != nil {
		slog.WarnContext(ctx, "the relay keeps the blocked pairs it had, since the company's were not copied", "error", errorValue)
	}
}

func (service *Service) copyMemberBlockPairsFrom(ctx context.Context, client *centralplane.Client) error {
	relay, errorValue := service.buzzDatabase()
	if errorValue != nil {
		return errorValue
	}
	return copyMemberBlockPairs(ctx, client, relay)
}

func copyMemberBlockPairs(ctx context.Context, client *centralplane.Client, relay *sql.DB) error {
	answered, errorValue := client.MemberBlockPairs(ctx)
	if errorValue != nil {
		return errorValue
	}
	pairs := relayBlockedPairsOf(ctx, answered)
	if errorValue := replaceRelayBlockedPairs(ctx, relay, pairs); errorValue != nil {
		return fmt.Errorf("writing %d blocked pairs into the relay: %w", len(pairs), errorValue)
	}
	return nil
}

// relayBlockedPairsOf turns the record's answer into one row per pair, the
// lesser key first. A key that is not a messenger public key cannot be in any
// conversation, so its pair is left out and named in a warning.
func relayBlockedPairsOf(ctx context.Context, answered []centralplane.MemberBlockPair) []relayBlockedPair {
	pairs := []relayBlockedPair{}
	seen := map[string]bool{}
	for _, answer := range answered {
		pair, isReadable := relayBlockedPairOf(answer)
		if !isReadable {
			slog.WarnContext(ctx, "a blocked pair names a key that is no messenger public key, so the relay is not given it",
				"blockingKey", answer.BlockingKey, "blockedKey", answer.BlockedKey)
			continue
		}
		identity := hex.EncodeToString(pair.firstKey) + hex.EncodeToString(pair.secondKey)
		if seen[identity] {
			continue
		}
		seen[identity] = true
		pairs = append(pairs, pair)
	}
	return pairs
}

func relayBlockedPairOf(answer centralplane.MemberBlockPair) (relayBlockedPair, bool) {
	blockingKey, isBlockingReadable := buzzPublicKeyOf(answer.BlockingKey)
	blockedKey, isBlockedReadable := buzzPublicKeyOf(answer.BlockedKey)
	if !isBlockingReadable || !isBlockedReadable || bytes.Equal(blockingKey, blockedKey) {
		return relayBlockedPair{}, false
	}
	if bytes.Compare(blockingKey, blockedKey) > 0 {
		return relayBlockedPair{firstKey: blockedKey, secondKey: blockingKey}, true
	}
	return relayBlockedPair{firstKey: blockingKey, secondKey: blockedKey}, true
}

func buzzPublicKeyOf(hexadecimal string) ([]byte, bool) {
	key, errorValue := hex.DecodeString(strings.ToLower(hexadecimal))
	if errorValue != nil || len(key) != buzzPublicKeyBytes {
		return nil, false
	}
	return key, true
}

func replaceRelayBlockedPairs(ctx context.Context, relay *sql.DB, pairs []relayBlockedPair) error {
	transaction, errorValue := relay.BeginTx(ctx, nil)
	if errorValue != nil {
		return errorValue
	}
	defer transaction.Rollback()
	firstKeys := make([][]byte, 0, len(pairs))
	secondKeys := make([][]byte, 0, len(pairs))
	for _, pair := range pairs {
		firstKeys = append(firstKeys, pair.firstKey)
		secondKeys = append(secondKeys, pair.secondKey)
	}
	for _, statement := range []struct {
		sql       string
		arguments []any
	}{
		{sql: `CREATE SCHEMA IF NOT EXISTS internkim`},
		{sql: `CREATE TABLE IF NOT EXISTS internkim.member_block_pair (
			first_pubkey bytea NOT NULL,
			second_pubkey bytea NOT NULL,
			PRIMARY KEY (first_pubkey, second_pubkey))`},
		{sql: `DELETE FROM internkim.member_block_pair`},
		{
			sql: `INSERT INTO internkim.member_block_pair (first_pubkey, second_pubkey)
				SELECT first_pubkey, second_pubkey FROM unnest($1::bytea[], $2::bytea[]) AS pair (first_pubkey, second_pubkey)`,
			arguments: []any{pq.ByteaArray(firstKeys), pq.ByteaArray(secondKeys)},
		},
	} {
		if _, errorValue := transaction.ExecContext(ctx, statement.sql, statement.arguments...); errorValue != nil {
			return errorValue
		}
	}
	return transaction.Commit()
}
