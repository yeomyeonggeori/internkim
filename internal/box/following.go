package box

import (
	"context"
	"encoding/json"
	"net/http"
	"time"
)

type Following struct {
	Session        Session
	Keyring        Keyring
	ReportFollowed func(ctx context.Context, followedThrough time.Time) error
}

func (client Client) ReportFollowed(ctx context.Context, identity Identity, followedThrough time.Time) error {
	body, errorValue := json.Marshal(map[string]time.Time{"followedThrough": followedThrough})
	if errorValue != nil {
		return errorValue
	}
	response, errorValue := client.post(ctx, identity, "/api/box/followed", body)
	if errorValue != nil {
		return errorValue
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusNoContent {
		return refusalOf(response, "reporting how far this box followed the company's log")
	}
	return nil
}
