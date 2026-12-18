package admind

import (
	"context"
	"database/sql"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/centralplane"
)

var (
	firstBlockKey  = strings.Repeat("1a", 32)
	secondBlockKey = strings.Repeat("2b", 32)
	thirdBlockKey  = strings.Repeat("3c", 32)
)

type recordOfBlocks struct {
	status int
	body   string
}

func clientOfTheRecordOfBlocks(t *testing.T, record *recordOfBlocks) *centralplane.Client {
	t.Helper()
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		if request.URL.Path != "/api/agent/member-block-pairs" {
			writer.WriteHeader(http.StatusNotFound)
			return
		}
		writer.WriteHeader(record.status)
		writer.Write([]byte(record.body))
	}))
	t.Cleanup(server.Close)
	return centralplane.New(centralplane.Settings{AppURL: server.URL, HostCredential: func() string { return "agent-key" }, ProjectURL: server.URL, PublishableKey: "publishable"})
}

func pairsAnswered(pairs ...[2]string) string {
	written := []string{}
	for _, pair := range pairs {
		written = append(written, `{"blockingKey":"`+pair[0]+`","blockedKey":"`+pair[1]+`"}`)
	}
	return `{"pairs":[` + strings.Join(written, ",") + `]}`
}

func pairsTheRelayHolds(t *testing.T, relay *sql.DB) []string {
	t.Helper()
	rows, errorValue := relay.Query(`SELECT encode(first_pubkey, 'hex') || '|' || encode(second_pubkey, 'hex') FROM internkim.member_block_pair ORDER BY 1`)
	if errorValue != nil {
		t.Fatalf("read the relay's pairs: %v", errorValue)
	}
	defer rows.Close()
	held := []string{}
	for rows.Next() {
		var pair string
		if errorValue := rows.Scan(&pair); errorValue != nil {
			t.Fatalf("read a pair: %v", errorValue)
		}
		held = append(held, pair)
	}
	return held
}

func heldPair(firstKey string, secondKey string) string {
	return firstKey + "|" + secondKey
}

func TestTheRelayIsGivenTheCompanysBlockedPairsOncePerPair(t *testing.T) {
	relay := disposableRelayDatabase(t)
	record := &recordOfBlocks{status: http.StatusOK, body: pairsAnswered(
		[2]string{secondBlockKey, firstBlockKey},
		[2]string{strings.ToUpper(firstBlockKey), secondBlockKey},
		[2]string{firstBlockKey, thirdBlockKey},
	)}

	if errorValue := copyMemberBlockPairs(context.Background(), clientOfTheRecordOfBlocks(t, record), relay); errorValue != nil {
		t.Fatal(errorValue)
	}

	held := pairsTheRelayHolds(t, relay)
	if !slices.Equal(held, []string{heldPair(firstBlockKey, secondBlockKey), heldPair(firstBlockKey, thirdBlockKey)}) {
		t.Fatalf("the relay holds %v", held)
	}
}

func TestABlockTheCompanyLiftedLeavesTheRelay(t *testing.T) {
	relay := disposableRelayDatabase(t)
	record := &recordOfBlocks{status: http.StatusOK, body: pairsAnswered(
		[2]string{firstBlockKey, secondBlockKey},
		[2]string{firstBlockKey, thirdBlockKey},
	)}
	client := clientOfTheRecordOfBlocks(t, record)
	if errorValue := copyMemberBlockPairs(context.Background(), client, relay); errorValue != nil {
		t.Fatal(errorValue)
	}

	record.body = pairsAnswered([2]string{thirdBlockKey, firstBlockKey})
	if errorValue := copyMemberBlockPairs(context.Background(), client, relay); errorValue != nil {
		t.Fatal(errorValue)
	}

	held := pairsTheRelayHolds(t, relay)
	if !slices.Equal(held, []string{heldPair(firstBlockKey, thirdBlockKey)}) {
		t.Fatalf("the lifted block is still copied: %v", held)
	}

	record.body = pairsAnswered()
	if errorValue := copyMemberBlockPairs(context.Background(), client, relay); errorValue != nil {
		t.Fatal(errorValue)
	}
	if held := pairsTheRelayHolds(t, relay); len(held) != 0 {
		t.Fatalf("a company without blocks leaves the relay holding %v", held)
	}
}

func TestTheRelayKeepsItsPairsWhenTheRecordCannotSay(t *testing.T) {
	relay := disposableRelayDatabase(t)
	record := &recordOfBlocks{status: http.StatusOK, body: pairsAnswered([2]string{firstBlockKey, secondBlockKey})}
	client := clientOfTheRecordOfBlocks(t, record)
	if errorValue := copyMemberBlockPairs(context.Background(), client, relay); errorValue != nil {
		t.Fatal(errorValue)
	}

	for name, failing := range map[string]recordOfBlocks{
		"a refusal":           {status: http.StatusBadGateway, body: `{"error":"the record is down"}`},
		"an answer of no one": {status: http.StatusOK, body: `{}`},
		"an unreadable body":  {status: http.StatusOK, body: `<html>`},
	} {
		*record = failing
		if errorValue := copyMemberBlockPairs(context.Background(), client, relay); errorValue == nil {
			t.Fatalf("%s: was copied as if the record had answered", name)
		}
		if held := pairsTheRelayHolds(t, relay); !slices.Equal(held, []string{heldPair(firstBlockKey, secondBlockKey)}) {
			t.Fatalf("%s: the relay's pairs changed to %v", name, held)
		}
	}
}

func TestAPairNamingNoMessengerKeyIsNotWritten(t *testing.T) {
	relay := disposableRelayDatabase(t)
	record := &recordOfBlocks{status: http.StatusOK, body: pairsAnswered(
		[2]string{firstBlockKey, secondBlockKey},
		[2]string{firstBlockKey, "zz" + thirdBlockKey[2:]},
		[2]string{firstBlockKey, thirdBlockKey[:62]},
		[2]string{thirdBlockKey + "00", secondBlockKey},
		[2]string{"", secondBlockKey},
		[2]string{thirdBlockKey, thirdBlockKey},
	)}

	if errorValue := copyMemberBlockPairs(context.Background(), clientOfTheRecordOfBlocks(t, record), relay); errorValue != nil {
		t.Fatal(errorValue)
	}

	held := pairsTheRelayHolds(t, relay)
	if !slices.Equal(held, []string{heldPair(firstBlockKey, secondBlockKey)}) {
		t.Fatalf("the relay was given %v", held)
	}
}
