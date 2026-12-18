package centralplane

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
)

const (
	memberBlocksPath     = "/api/agent/member-blocks"
	memberBlockPairsPath = "/api/agent/member-block-pairs"
)

// MemberBlockPair is one block between two members of the company, each named
// by the messenger public key the record holds for them, in hexadecimal. The
// record answers it as written; a reader checks the keys before trusting them.
type MemberBlockPair struct {
	BlockingKey string `json:"blockingKey"`
	BlockedKey  string `json:"blockedKey"`
}

// MemberBlockCounterparts answers the members who stand in a block with the
// one named, whichever of the two placed it. The relay asks the same route
// before a member writes into a direct conversation.
func (client *Client) MemberBlockCounterparts(ctx context.Context, memberID string) ([]string, error) {
	var answer struct {
		MemberIDs []string `json:"memberIDs"`
	}
	if errorValue := client.askAboutBlocks(ctx, memberBlocksPath, map[string]string{"memberID": memberID}, &answer); errorValue != nil {
		return nil, fmt.Errorf("the blocks of member %s: %w", memberID, errorValue)
	}
	return answer.MemberIDs, nil
}

// MemberBlockPairs answers every block in the company whose two members both
// have a messenger key. A block where either member has none is left out,
// since nothing on the messenger could name that member.
func (client *Client) MemberBlockPairs(ctx context.Context) ([]MemberBlockPair, error) {
	var answer struct {
		Pairs []MemberBlockPair `json:"pairs"`
	}
	if errorValue := client.askAboutBlocks(ctx, memberBlockPairsPath, map[string]string{}, &answer); errorValue != nil {
		return nil, fmt.Errorf("the blocks of the company: %w", errorValue)
	}
	if answer.Pairs == nil {
		return nil, fmt.Errorf("the blocks of the company: the record answered without its pairs")
	}
	return answer.Pairs, nil
}

func (client *Client) askAboutBlocks(ctx context.Context, path string, asked any, answer any) error {
	if client == nil || !client.settings.Configured() {
		return fmt.Errorf("central plane is not configured")
	}
	payload, errorValue := json.Marshal(asked)
	if errorValue != nil {
		return errorValue
	}
	request, errorValue := http.NewRequestWithContext(ctx, http.MethodPost,
		strings.TrimSuffix(client.settings.AppURL, "/")+path, bytes.NewReader(payload))
	if errorValue != nil {
		return errorValue
	}
	request.Header.Set("Authorization", "Bearer "+client.settings.HostCredential())
	request.Header.Set("Content-Type", "application/json")

	response, errorValue := client.httpClient.Do(request)
	if errorValue != nil {
		return errorValue
	}
	defer response.Body.Close()
	if response.StatusCode >= 300 {
		return fmt.Errorf("the record refused %s: %s", path, response.Status)
	}
	if errorValue := json.NewDecoder(response.Body).Decode(answer); errorValue != nil {
		return fmt.Errorf("the record answered %s in a shape this host cannot read: %w", path, errorValue)
	}
	return nil
}
