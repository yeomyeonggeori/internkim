package mail

import (
	"net"
	"strconv"
	"testing"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/mail/mailtest"
)

var (
	firstMailUser  = mailtest.User{Username: "first@example.com", Password: "first-secret", Mailboxes: []string{"Archive", "FirstOnly"}}
	secondMailUser = mailtest.User{Username: "second@example.com", Password: "second-secret", Mailboxes: []string{"SecondOnly"}}
)

func accountOn(server *mailtest.Server, user mailtest.User) Account {
	host, port, _ := net.SplitHostPort(server.Address)
	portNumber, _ := strconv.Atoi(port)
	return Account{
		Email:        user.Username,
		IMAPHost:     host,
		IMAPPort:     portNumber,
		IMAPSecurity: securityNone,
		IMAPUsername: user.Username,
		IMAPPassword: user.Password,
	}
}

func inboxPage() MessageListRequest {
	return MessageListRequest{Mailbox: "INBOX", Limit: 50}
}

func waitUntil(t *testing.T, what string, condition func() bool) {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for !condition() {
		if time.Now().After(deadline) {
			t.Fatalf("waited five seconds for %s", what)
		}
		time.Sleep(10 * time.Millisecond)
	}
}

func mailboxNames(mailboxes []MailboxResponse) map[string]bool {
	names := map[string]bool{}
	for _, mailbox := range mailboxes {
		names[mailbox.Name] = true
	}
	return names
}

func TestPooledBackendSignsInOnceForConsecutiveCalls(t *testing.T) {
	server := mailtest.Start(t, firstMailUser)
	backend := NewPooledBackend(nil)
	defer backend.Close()
	account := accountOn(server, firstMailUser)

	for range 3 {
		if _, errorValue := backend.ListMailboxes(t.Context(), account); errorValue != nil {
			t.Fatal(errorValue)
		}
		if _, errorValue := backend.ListMessages(t.Context(), account, inboxPage()); errorValue != nil {
			t.Fatal(errorValue)
		}
	}

	if connections := server.Connections(); connections != 1 {
		t.Fatalf("six calls signed in %d times", connections)
	}
}

func TestPooledSessionNeverServesAnotherAccount(t *testing.T) {
	server := mailtest.Start(t, firstMailUser, secondMailUser)
	backend := NewPooledBackend(nil)
	defer backend.Close()

	if _, errorValue := backend.ListMailboxes(t.Context(), accountOn(server, firstMailUser)); errorValue != nil {
		t.Fatal(errorValue)
	}
	mailboxes, errorValue := backend.ListMailboxes(t.Context(), accountOn(server, secondMailUser))
	if errorValue != nil {
		t.Fatal(errorValue)
	}

	names := mailboxNames(mailboxes)
	if names["FirstOnly"] || !names["SecondOnly"] {
		t.Fatalf("the second account was answered with %v", names)
	}
	if connections := server.Connections(); connections != 2 {
		t.Fatalf("two accounts signed in %d times", connections)
	}
}

func TestPooledSessionIsNotReusedOnceThePasswordChanges(t *testing.T) {
	server := mailtest.Start(t, firstMailUser)
	backend := NewPooledBackend(nil)
	defer backend.Close()
	account := accountOn(server, firstMailUser)
	if _, errorValue := backend.ListMailboxes(t.Context(), account); errorValue != nil {
		t.Fatal(errorValue)
	}

	account.IMAPPassword = "a-password-the-server-refuses"
	_, errorValue := backend.ListMailboxes(t.Context(), account)

	if errorValue == nil {
		t.Fatal("a call carrying a wrong password was answered from the open session")
	}
	if connections := server.Connections(); connections != 2 {
		t.Fatalf("the changed password signed in %d times in all", connections)
	}
}

func TestPooledSessionLeftInAnotherMailboxListsTheOneAsked(t *testing.T) {
	server := mailtest.Start(t, firstMailUser)
	server.Deliver(t, firstMailUser.Username, "INBOX", 2)
	server.Deliver(t, firstMailUser.Username, "Archive", 1)
	backend := NewPooledBackend(nil)
	defer backend.Close()
	account := accountOn(server, firstMailUser)
	seen := true
	if errorValue := backend.MarkMessage(t.Context(), account, "Archive", 1, MessageMarkRequest{Seen: &seen}); errorValue != nil {
		t.Fatal(errorValue)
	}

	page, errorValue := backend.ListMessages(t.Context(), account, inboxPage())
	if errorValue != nil {
		t.Fatal(errorValue)
	}

	if len(page.Messages) != 2 || page.Messages[0].Mailbox != "INBOX" || page.Messages[0].IsRead {
		t.Fatalf("the inbox page = %+v", page.Messages)
	}
	if connections := server.Connections(); connections != 1 {
		t.Fatalf("the two calls signed in %d times", connections)
	}
}

func TestServerRefusalKeepsTheSessionSignedIn(t *testing.T) {
	server := mailtest.Start(t, firstMailUser)
	backend := NewPooledBackend(nil)
	defer backend.Close()
	account := accountOn(server, firstMailUser)

	if _, errorValue := backend.ListMessages(t.Context(), account, MessageListRequest{Mailbox: "Missing", Limit: 50}); errorValue == nil {
		t.Fatal("a mailbox the server does not have was listed")
	}
	if _, errorValue := backend.ListMailboxes(t.Context(), account); errorValue != nil {
		t.Fatal(errorValue)
	}

	if connections := server.Connections(); connections != 1 {
		t.Fatalf("a refused call and the next signed in %d times", connections)
	}
}

func TestDroppedSessionIsReplacedWithinTheSameCall(t *testing.T) {
	server := mailtest.Start(t, firstMailUser)
	backend := NewPooledBackend(nil)
	defer backend.Close()
	account := accountOn(server, firstMailUser)
	if _, errorValue := backend.ListMailboxes(t.Context(), account); errorValue != nil {
		t.Fatal(errorValue)
	}

	server.DropConnections()
	_, errorValue := backend.ListMailboxes(t.Context(), account)

	if errorValue != nil {
		t.Fatalf("the call after a dropped session failed: %v", errorValue)
	}
	if connections := server.Connections(); connections != 2 {
		t.Fatalf("signed in %d times across the drop", connections)
	}
}

func TestIdleSessionSignsOutWithoutWaitingForAnotherCall(t *testing.T) {
	server := mailtest.Start(t, firstMailUser)
	backend := NewPooledBackend(nil)
	defer backend.Close()
	backend.idleTTL = 50 * time.Millisecond

	if _, errorValue := backend.ListMailboxes(t.Context(), accountOn(server, firstMailUser)); errorValue != nil {
		t.Fatal(errorValue)
	}

	waitUntil(t, "the idle session to sign out", func() bool { return server.OpenConnections() == 0 })
}

func TestClosingThePoolSignsOutEverySession(t *testing.T) {
	server := mailtest.Start(t, firstMailUser, secondMailUser)
	backend := NewPooledBackend(nil)
	for _, user := range []mailtest.User{firstMailUser, secondMailUser} {
		if _, errorValue := backend.ListMailboxes(t.Context(), accountOn(server, user)); errorValue != nil {
			t.Fatal(errorValue)
		}
	}

	backend.Close()

	waitUntil(t, "every session to sign out", func() bool { return server.OpenConnections() == 0 })
}
