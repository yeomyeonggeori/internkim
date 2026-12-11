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

func TestABoxReportsHowFarItFollowedTheLogSignedByItsKey(t *testing.T) {
	identity := freshTestIdentity(t)
	followedThrough := time.Date(2026, 12, 14, 9, 0, 0, 123000000, time.UTC)
	var reported struct{ FollowedThrough time.Time }
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		if request.URL.Path != "/api/box/followed" || !strings.HasPrefix(request.Header.Get("Authorization"), "Bearer ") {
			http.Error(writer, "not a signed report", http.StatusUnauthorized)
			return
		}
		json.NewDecoder(request.Body).Decode(&reported)
		writer.WriteHeader(http.StatusNoContent)
	}))
	defer server.Close()

	if errorValue := (Client{AppURL: server.URL}).ReportFollowed(context.Background(), identity, followedThrough); errorValue != nil {
		t.Fatal(errorValue)
	}
	if !reported.FollowedThrough.Equal(followedThrough) {
		t.Fatalf("the plane was told the box followed the log through %s, want %s", reported.FollowedThrough, followedThrough)
	}
}

func TestABoxNoCompanyHoldsIsToldItsReportWasRefused(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		http.Error(writer, `{"message":"this box belongs to no company yet"}`, http.StatusNotFound)
	}))
	defer server.Close()

	errorValue := (Client{AppURL: server.URL}).ReportFollowed(context.Background(), freshTestIdentity(t), time.Now())

	if errorValue == nil || !strings.Contains(errorValue.Error(), "belongs to no company") {
		t.Fatalf("a refused report answered %v", errorValue)
	}
}
