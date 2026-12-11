package walstream_test

import (
	"context"
	"errors"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/box"
	"github.com/yeomyeonggeori/internkim/internal/walstream/carriedpostgresql"
)

func TestAFollowerOfTheCarriedPostgreSQLKeepsUpWhileItFollowsAndNotOnceItStops(t *testing.T) {
	database := carriedpostgresql.Find(t)
	company := carriedpostgresql.ACompanyStore(t)
	running := database.Start(t)
	running.Execute(t, "CREATE TABLE minutes (id serial PRIMARY KEY, body text NOT NULL)")
	follower := database.Follower(company)
	follower.Progress = &box.LogProgress{}

	following, stopFollowing := context.WithCancel(context.Background())
	followed := make(chan error, 1)
	go func() { followed <- follower.Run(following) }()
	carriedpostgresql.WaitForABaseBackup(t, company.Destination)
	running.Execute(t, "INSERT INTO minutes (body) VALUES ('세 번째 회의, kept before the heartbeat')")
	if errorValue := follower.Progress.KeepsUp(); errorValue != nil {
		t.Fatalf("a follower streaming the carried PostgreSQL does not keep up: %v", errorValue)
	}
	stopFollowing()
	<-followed

	if errorValue := follower.Progress.KeepsUp(); !errors.Is(errorValue, box.ErrLogNotFollowed) {
		t.Fatalf("a follower that stopped keeps up by %v, so a heartbeat could vouch for WAL nobody keeps", errorValue)
	}
}
