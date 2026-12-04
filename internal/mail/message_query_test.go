package mail

import (
	"testing"

	"github.com/emersion/go-imap/v2"
)

func TestMailMessagePageUIDsReturnNewestFirst(t *testing.T) {
	uids := MessagePageUIDs([]imap.UID{7, 9, 8}, 2)
	if len(uids) != 2 || uids[0] != 9 || uids[1] != 8 {
		t.Fatalf("uids = %#v", uids)
	}
}

func TestNewestMessageSeqSetComputesExactTailRange(t *testing.T) {
	seqSet, hasMore := newestMessageSeqSet(100, 25)
	if !hasMore {
		t.Fatal("expected hasMore when numMessages > limit")
	}
	if seqSet.String() != "76:100" {
		t.Fatalf("seqSet = %q want 76:100", seqSet.String())
	}

	smallSet, hasMoreSmall := newestMessageSeqSet(10, 25)
	if hasMoreSmall {
		t.Fatal("expected hasMore=false when numMessages <= limit")
	}
	if smallSet.String() != "1:10" {
		t.Fatalf("smallSet = %q want 1:10", smallSet.String())
	}

	emptySet, hasMoreEmpty := newestMessageSeqSet(0, 25)
	if hasMoreEmpty || len(emptySet) != 0 {
		t.Fatalf("emptySet = %v hasMore = %v", emptySet, hasMoreEmpty)
	}
}

func TestIMAPPoolKeyDistinguishesAccountsWithoutPlaintextPassword(t *testing.T) {
	first := aConfiguredAccount()
	second := aConfiguredAccount()
	second.IMAPPassword = "different-secret"

	firstKey := imapPoolKey(first)
	secondKey := imapPoolKey(second)
	if firstKey == secondKey {
		t.Fatal("different credentials must not share a pool key")
	}
	if len(firstKey) != 64 {
		t.Fatalf("expected sha256 hex digest, got len=%d", len(firstKey))
	}
}
