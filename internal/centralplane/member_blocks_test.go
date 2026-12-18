package centralplane

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
)

func clientOfARecordAnswering(t *testing.T, status int, body string) (*Client, *string) {
	t.Helper()
	askedPath := ""
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		askedPath = request.URL.Path
		writer.WriteHeader(status)
		writer.Write([]byte(body))
	}))
	t.Cleanup(server.Close)
	return New(Settings{AppURL: server.URL, HostCredential: func() string { return "key" }, ProjectURL: server.URL, PublishableKey: "publishable"}), &askedPath
}

func TestMemberBlockPairsReadsEveryPairTheRecordAnswers(t *testing.T) {
	client, askedPath := clientOfARecordAnswering(t, http.StatusOK,
		`{"pairs":[{"blockingKey":"aa","blockedKey":"bb"},{"blockingKey":"cc","blockedKey":"dd"}]}`)

	pairs, errorValue := client.MemberBlockPairs(context.Background())
	if errorValue != nil {
		t.Fatal(errorValue)
	}

	if *askedPath != memberBlockPairsPath {
		t.Fatalf("asked %s", *askedPath)
	}
	if len(pairs) != 2 || pairs[0] != (MemberBlockPair{BlockingKey: "aa", BlockedKey: "bb"}) || pairs[1].BlockedKey != "dd" {
		t.Fatalf("read %v", pairs)
	}
}

func TestMemberBlockPairsReadsAnEmptyCompanyAsNoPairs(t *testing.T) {
	client, _ := clientOfARecordAnswering(t, http.StatusOK, `{"pairs":[]}`)

	pairs, errorValue := client.MemberBlockPairs(context.Background())

	if errorValue != nil || pairs == nil || len(pairs) != 0 {
		t.Fatalf("a company without blocks answers an empty list, read %v and %v", pairs, errorValue)
	}
}

func TestMemberBlockPairsRefusesAnAnswerWithoutItsPairs(t *testing.T) {
	for name, answer := range map[string]struct {
		status int
		body   string
	}{
		"a refusal":          {http.StatusBadGateway, `{"error":"down"}`},
		"no pairs named":     {http.StatusOK, `{}`},
		"an unreadable body": {http.StatusOK, `not json`},
	} {
		client, _ := clientOfARecordAnswering(t, answer.status, answer.body)

		if pairs, errorValue := client.MemberBlockPairs(context.Background()); errorValue == nil {
			t.Fatalf("%s: read as %v rather than refused, which would empty the relay's copy", name, pairs)
		}
	}
}
