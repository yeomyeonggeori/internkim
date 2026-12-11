package box

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

type releasePlane struct {
	isFollower  bool
	shortRounds int
	aimed       int
}

func (plane *releasePlane) serve(t *testing.T) *httptest.Server {
	t.Helper()
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		switch request.URL.Path {
		case "/api/box/session":
			json.NewEncoder(writer).Encode(map[string]any{"holdsTheCompany": !plane.isFollower})
		case "/api/box/release":
			plane.aimed++
			if plane.isFollower {
				http.Error(writer, "only the box that holds the company aims its other boxes at a release", http.StatusConflict)
				return
			}
			shortOfIt := []BoxShortOfRelease{}
			if plane.aimed <= plane.shortRounds {
				shortOfIt = append(shortOfIt, BoxShortOfRelease{HostName: "follower-sample", PackageVersion: "v0.0.1"})
			}
			json.NewEncoder(writer).Encode(map[string]any{"otherBoxesShortOfIt": shortOfIt})
		default:
			http.NotFound(writer, request)
		}
	}))
	t.Cleanup(server.Close)
	return server
}

func releaseOrderFor(t *testing.T, server *httptest.Server, now func() time.Time, sleep func(time.Duration)) ReleaseOrder {
	t.Helper()
	return ReleaseOrder{
		Client:         Client{AppURL: server.URL, HTTPClient: server.Client(), Now: now},
		Identity:       identityWithEncryptionSeed(t, strings.Repeat("A", 43)),
		PackageVersion: "v0.0.1",
		Wait:           time.Minute,
		Interval:       15 * time.Second,
		Sleep:          sleep,
	}
}

func TestAFollowerTakesTheReleaseItWasAimedAtWithoutAimingOthers(t *testing.T) {
	plane := &releasePlane{isFollower: true}
	order := releaseOrderFor(t, plane.serve(t), time.Now, func(time.Duration) { t.Fatal("a follower has no one to wait for") })

	if errorValue := order.TheOtherBoxesTakeItFirst(context.Background(), "v0.0.2"); errorValue != nil {
		t.Fatalf("a follower must go on to install the release it follows, got %v", errorValue)
	}
	if plane.aimed != 0 {
		t.Fatalf("a follower must not aim the company's other boxes, but it asked %d times", plane.aimed)
	}
}

func TestTheHolderWaitsForTheOtherBoxesBeforeItInstalls(t *testing.T) {
	plane := &releasePlane{shortRounds: 2}
	slept := 0
	order := releaseOrderFor(t, plane.serve(t), time.Now, func(time.Duration) { slept++ })

	if errorValue := order.TheOtherBoxesTakeItFirst(context.Background(), "v0.0.2"); errorValue != nil {
		t.Fatalf("the holder must install once the other boxes run the release, got %v", errorValue)
	}
	if plane.aimed != 3 || slept != 2 {
		t.Fatalf("expected two rounds of waiting before the follower caught up, got %d aims and %d sleeps", plane.aimed, slept)
	}
}

func TestTheHolderStaysWhereItIsWhenAFollowerNeverCatchesUp(t *testing.T) {
	plane := &releasePlane{shortRounds: 1000}
	clock := time.Unix(1_800_000_000, 0)
	order := releaseOrderFor(t, plane.serve(t), func() time.Time { return clock }, func(interval time.Duration) { clock = clock.Add(interval) })

	errorValue := order.TheOtherBoxesTakeItFirst(context.Background(), "v0.0.2")

	if errorValue == nil || !strings.Contains(errorValue.Error(), "follower-sample") {
		t.Fatalf("the holder must refuse to install past a follower that never took the release, got %v", errorValue)
	}
}
