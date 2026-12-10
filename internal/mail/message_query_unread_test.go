package mail

import (
	"testing"

	"github.com/emersion/go-imap/v2"
)

func TestUnreadOnlySearchAsksTheServerForUnseenMessages(t *testing.T) {
	selectedMailbox := &imap.SelectData{NumMessages: 379, UIDNext: 400}
	criteria := messageSearchCriteria(selectedMailbox, MessageListRequest{Mailbox: "INBOX", UnreadOnly: true, Limit: 25})
	if len(criteria.NotFlag) != 1 || criteria.NotFlag[0] != imap.FlagSeen {
		t.Fatalf("not flags = %#v, want only \\Seen", criteria.NotFlag)
	}
	if len(criteria.Text) != 0 {
		t.Fatalf("text = %#v, want none", criteria.Text)
	}
}

func TestUnreadOnlySearchKeepsTheSearchTerms(t *testing.T) {
	selectedMailbox := &imap.SelectData{NumMessages: 379, UIDNext: 400}
	criteria := messageSearchCriteria(selectedMailbox, MessageListRequest{Mailbox: "INBOX", Query: "invoice", UnreadOnly: true, Limit: 25})
	if len(criteria.Text) != 1 || criteria.Text[0] != "invoice" || len(criteria.NotFlag) != 1 {
		t.Fatalf("criteria = %#v", criteria)
	}
}

func TestOnlyAnUnfilteredRequestListsTheWholeMailbox(t *testing.T) {
	cases := map[string]struct {
		input MessageListRequest
		want  bool
	}{
		"plain":       {MessageListRequest{Mailbox: "INBOX"}, true},
		"unread only": {MessageListRequest{Mailbox: "INBOX", UnreadOnly: true}, false},
		"search":      {MessageListRequest{Mailbox: "INBOX", Query: "invoice"}, false},
	}
	for name, testCase := range cases {
		if got := testCase.input.listsWholeMailbox(); got != testCase.want {
			t.Fatalf("%s: listsWholeMailbox = %v, want %v", name, got, testCase.want)
		}
	}
}

func TestUnreadOnlyCursorCarriesTheFilter(t *testing.T) {
	cursor, errorValue := DecodeMessageCursor(NextMessageCursor(MessageListRequest{Mailbox: "INBOX", UnreadOnly: true, Limit: 2}, []imap.UID{30, 12}, true))
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	if !cursor.UnreadOnly || cursor.BeforeUID != 12 || cursor.Mailbox != "INBOX" {
		t.Fatalf("cursor = %#v", cursor)
	}
}
