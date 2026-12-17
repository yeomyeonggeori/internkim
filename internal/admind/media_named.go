package admind

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"strings"
)

const mediaNamedPath = "/media/api/named"

const liveMessageAttachmentTagsQuery = `
WITH latest_edit AS (
  SELECT DISTINCT ON (edit.community_id, target.message_id) edit.community_id, target.message_id, edit.tags
  FROM events edit
  CROSS JOIN LATERAL (
    SELECT tag->>1 AS message_id FROM jsonb_array_elements(edit.tags) tag WHERE tag->>0 = 'e' LIMIT 1) target
  WHERE edit.kind = 40003 AND edit.deleted_at IS NULL
  ORDER BY edit.community_id, target.message_id, edit.created_at DESC
)
SELECT COALESCE(latest_edit.tags, message.tags)::text
FROM events message
JOIN channels channel ON channel.id = message.channel_id AND channel.deleted_at IS NULL
LEFT JOIN latest_edit ON latest_edit.community_id = message.community_id
  AND latest_edit.message_id = encode(message.id, 'hex')
WHERE message.kind = 9 AND message.deleted_at IS NULL
  AND COALESCE(latest_edit.tags, message.tags) @> '[["imeta"]]'`

var mediaURLDigestPattern = regexp.MustCompile(`/media/([0-9a-f]{64})(\.[^/]*)?$`)

type mediaNamedAnswer struct {
	Digests []string `json:"digests"`
}

func (service *Service) handleMediaNamed(responseWriter http.ResponseWriter, request *http.Request) {
	if !arrivedOnRequesterSocket(request) {
		http.Error(responseWriter, "only the relay asks what the messenger's messages name", http.StatusForbidden)
		return
	}
	if request.Method != http.MethodGet {
		http.Error(responseWriter, "GET only", http.StatusMethodNotAllowed)
		return
	}
	relay, errorValue := service.buzzDatabase()
	if errorValue != nil {
		http.Error(responseWriter, "the messenger's messages cannot be read, so nothing is said about what they name: "+errorValue.Error(), http.StatusServiceUnavailable)
		return
	}
	digests, errorValue := attachmentDigestsLiveMessagesName(request.Context(), relay)
	if errorValue != nil {
		http.Error(responseWriter, "the messenger's messages were not read whole, so nothing is said about what they name: "+errorValue.Error(), http.StatusServiceUnavailable)
		return
	}
	service.writeJSON(responseWriter, mediaNamedAnswer{Digests: digests})
}

func attachmentDigestsLiveMessagesName(ctx context.Context, relay *sql.DB) ([]string, error) {
	sweepContext, cancel := context.WithTimeout(ctx, buzzDatabaseSweepBudget)
	defer cancel()
	rows, errorValue := relay.QueryContext(sweepContext, liveMessageAttachmentTagsQuery)
	if errorValue != nil {
		return nil, errorValue
	}
	defer rows.Close()
	named := map[string]bool{}
	for rows.Next() {
		var tagsDocument string
		if errorValue := rows.Scan(&tagsDocument); errorValue != nil {
			return nil, errorValue
		}
		digests, errorValue := attachmentDigestsOfTags(tagsDocument)
		if errorValue != nil {
			return nil, errorValue
		}
		for _, digest := range digests {
			named[digest] = true
		}
	}
	if errorValue := rows.Err(); errorValue != nil {
		return nil, errorValue
	}
	digests := make([]string, 0, len(named))
	for digest := range named {
		digests = append(digests, digest)
	}
	slices.Sort(digests)
	return digests, nil
}

func attachmentDigestsOfTags(tagsDocument string) ([]string, error) {
	var tags [][]string
	if errorValue := json.Unmarshal([]byte(tagsDocument), &tags); errorValue != nil {
		return nil, fmt.Errorf("a live message's tags could not be read, so its attachments would go uncounted: %w", errorValue)
	}
	digests := []string{}
	for _, tag := range tags {
		if len(tag) == 0 || tag[0] != "imeta" {
			continue
		}
		if digest := attachmentDigestOfImeta(tag[1:]); digest != "" {
			digests = append(digests, digest)
		}
	}
	return digests, nil
}

func attachmentDigestOfImeta(entries []string) string {
	described := map[string]string{}
	for _, entry := range entries {
		name, value, found := strings.Cut(entry, " ")
		if found && name != "" {
			described[name] = strings.TrimSpace(value)
		}
	}
	if described["url"] == "" {
		return ""
	}
	if parsed, errorValue := url.Parse(described["url"]); errorValue == nil {
		if match := mediaURLDigestPattern.FindStringSubmatch(parsed.Path); match != nil {
			return match[1]
		}
	}
	if mediaDigestPattern.MatchString(described["x"]) {
		return described["x"]
	}
	return ""
}
