package admind

import (
	"context"
	"database/sql"
	"encoding/json"
)

type buzzProfileContent struct {
	Name    string `json:"name"`
	Display string `json:"display_name"`
	Picture string `json:"picture"`
}

func latestProfilesByPubkey(ctx context.Context, database *sql.DB) (map[string]buzzProfileContent, error) {
	rows, errorValue := database.QueryContext(ctx,
		"SELECT DISTINCT ON (pubkey) encode(pubkey,'hex'), content FROM events WHERE kind = 0 ORDER BY pubkey, created_at DESC")
	if errorValue != nil {
		return nil, errorValue
	}
	defer rows.Close()
	profiles := map[string]buzzProfileContent{}
	for rows.Next() {
		var pubkey, content string
		if errorValue := rows.Scan(&pubkey, &content); errorValue != nil {
			return nil, errorValue
		}
		var profile buzzProfileContent
		if errorValue := json.Unmarshal([]byte(content), &profile); errorValue != nil {
			continue
		}
		profiles[pubkey] = profile
	}
	return profiles, rows.Err()
}
