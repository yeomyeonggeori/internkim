package centralplane

import (
	"context"
	"net/http"
	"strings"
)

// MemberOf answers which member the company knows at that address, or an empty
// string when nobody does. Somebody who has not been invited yet is an ordinary
// answer, not a failure.
func (client *Client) MemberOf(ctx context.Context, email string) (string, error) {
	member, isKnown, errorValue := client.MemberByEmail(ctx, email)
	if errorValue != nil || !isKnown {
		return "", errorValue
	}
	return member.MemberID, nil
}

func (client *Client) signAsMember(request *http.Request, session memberSession) {
	request.Header.Set("apikey", client.settings.PublishableKey)
	request.Header.Set("Authorization", "Bearer "+session.accessToken)
}

func nullableString(value string) any {
	if strings.TrimSpace(value) == "" {
		return nil
	}
	return value
}
