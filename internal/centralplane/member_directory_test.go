package centralplane

import (
	"context"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"
)

const oneMemberDirectory = `{"members":[{"memberID":"m1","email":"one@example.com","name":"이샘플","status":"active","isWorking":true,"canReadTheCompany":true}]}`

func countingDirectoryForTest(t *testing.T) (*Client, *atomic.Int32) {
	t.Helper()
	reads := &atomic.Int32{}
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		if request.Method == http.MethodGet && request.URL.Path == "/api/agent/member" {
			reads.Add(1)
		}
		writer.Header().Set("Content-Type", "application/json")
		_, _ = writer.Write([]byte(oneMemberDirectory))
	}))
	t.Cleanup(server.Close)
	client := New(Settings{AppURL: server.URL, HostCredential: func() string { return "agent-key" }, ProjectURL: server.URL, PublishableKey: "publishable"})
	return client, reads
}

func TestTheDirectoryIsReadOnceForEveryQuestionAskedOfIt(t *testing.T) {
	client, reads := countingDirectoryForTest(t)

	if _, errorValue := client.Members(context.Background()); errorValue != nil {
		t.Fatal(errorValue)
	}
	member, isKnown, errorValue := client.MemberByEmail(context.Background(), " One@Example.com ")
	if errorValue != nil || !isKnown || member.MemberID != "m1" {
		t.Fatalf("member = %+v, known = %v, error = %v", member, isKnown, errorValue)
	}
	if memberID, errorValue := client.MemberOf(context.Background(), "one@example.com"); errorValue != nil || memberID != "m1" {
		t.Fatalf("member ID = %q, error = %v", memberID, errorValue)
	}
	if got := reads.Load(); got != 1 {
		t.Fatalf("three questions read the directory %d times", got)
	}
}

func TestAForgottenDirectoryIsReadAgain(t *testing.T) {
	client, reads := countingDirectoryForTest(t)
	if _, errorValue := client.Members(context.Background()); errorValue != nil {
		t.Fatal(errorValue)
	}

	client.ForgetMembers()
	if _, errorValue := client.Members(context.Background()); errorValue != nil {
		t.Fatal(errorValue)
	}
	if got := reads.Load(); got != 2 {
		t.Fatalf("the directory was read %d times around a forget", got)
	}
}

func TestADirectoryWriteForgetsTheDirectory(t *testing.T) {
	client, reads := countingDirectoryForTest(t)
	if _, errorValue := client.Members(context.Background()); errorValue != nil {
		t.Fatal(errorValue)
	}

	if errorValue := client.WithdrawMember(context.Background(), "one@example.com"); errorValue != nil {
		t.Fatal(errorValue)
	}
	if _, errorValue := client.Members(context.Background()); errorValue != nil {
		t.Fatal(errorValue)
	}
	if got := reads.Load(); got != 2 {
		t.Fatalf("the directory was read %d times around a withdrawal", got)
	}
}

func TestAHeldDirectoryLastsItsLifetime(t *testing.T) {
	directory := heldDirectory{}
	now := time.Now()
	directory.keep([]Member{{MemberID: "m1"}}, directory.currentGeneration(), now.Add(memberDirectoryLifetime))

	if _, isHeld := directory.current(now); !isHeld {
		t.Fatal("a directory just read is not held")
	}
	if _, isHeld := directory.current(now.Add(memberDirectoryLifetime)); isHeld {
		t.Fatal("a directory outlived its lifetime")
	}
}

func TestADirectoryReadBeforeAForgetIsNotKept(t *testing.T) {
	directory := heldDirectory{}
	readInGeneration := directory.currentGeneration()

	directory.forget()
	directory.keep([]Member{{MemberID: "m1"}}, readInGeneration, time.Now().Add(memberDirectoryLifetime))

	if members, isHeld := directory.current(time.Now()); isHeld {
		t.Fatalf("members = %+v; a read that began before the change was kept after it", members)
	}
}
