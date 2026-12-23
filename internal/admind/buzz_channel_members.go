package admind

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"sort"
	"time"
)

func buzzChannelMemberPubkeys(ctx context.Context, relay *sql.DB, buzzChannelID string) ([]string, error) {
	roles, errorValue := buzzChannelMemberRoles(ctx, relay, buzzChannelID)
	if errorValue != nil {
		return nil, errorValue
	}
	held := make([]string, 0, len(roles))
	for pubkey := range roles {
		held = append(held, pubkey)
	}
	sort.Strings(held)
	return held, nil
}

func buzzChannelMemberRoles(ctx context.Context, relay *sql.DB, buzzChannelID string) (map[string]string, error) {
	rows, errorValue := relay.QueryContext(ctx,
		"SELECT encode(pubkey, 'hex'), role::text FROM channel_members WHERE channel_id = $1 AND removed_at IS NULL", buzzChannelID)
	if errorValue != nil {
		return nil, errorValue
	}
	defer rows.Close()
	held := map[string]string{}
	for rows.Next() {
		var pubkey, role string
		if errorValue := rows.Scan(&pubkey, &role); errorValue != nil {
			return nil, errorValue
		}
		held[pubkey] = role
	}
	return held, rows.Err()
}

func (service *Service) unseatFromRoom(
	ctx context.Context,
	connections *buzzActorConnections,
	channelID string,
	heldRoles map[string]string,
	pubkeys []string,
	seed string,
) (int, error) {
	actorSecret := service.buzzRoomActorSecret(ctx, heldRoles, seed)
	removed := 0
	var refusals []error
	for _, pubkey := range pubkeys {
		if _, isHeld := heldRoles[pubkey]; !isHeld {
			continue
		}
		if errorValue := connections.removeMember(ctx, actorSecret, channelID, pubkey); errorValue != nil {
			refusals = append(refusals, fmt.Errorf("unseating %s from %s: %w", pubkey, channelID, errorValue))
			continue
		}
		removed++
		time.Sleep(buzzSeatPacing)
	}
	return removed, errors.Join(refusals...)
}
