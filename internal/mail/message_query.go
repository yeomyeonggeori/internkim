package mail

import (
	"sort"
	"strings"

	"github.com/emersion/go-imap/v2"
	"github.com/emersion/go-imap/v2/imapclient"
)

const initialBackwardUIDWindow uint32 = 256

func newestMessageSeqSet(numMessages uint32, limit int) (imap.SeqSet, bool) {
	var seqSet imap.SeqSet
	if numMessages == 0 || limit <= 0 {
		return seqSet, false
	}
	var startSeq uint32 = 1
	if uint64(numMessages) > uint64(limit) {
		startSeq = numMessages - uint32(limit) + 1
	}
	seqSet.AddRange(startSeq, numMessages)
	return seqSet, startSeq > 1
}

func messageListUIDs(client *imapclient.Client, selectedMailbox *imap.SelectData, input MessageListRequest) ([]imap.UID, error) {
	if selectedMailbox == nil || selectedMailbox.NumMessages == 0 {
		return nil, nil
	}
	if input.BeforeUID == 1 {
		return nil, nil
	}
	if input.listsWholeMailbox() && input.BeforeUID > 0 {
		return backwardWindowUIDs(client, selectedMailbox, input)
	}
	criteria := messageSearchCriteria(selectedMailbox, input)
	searchData, errorValue := client.UIDSearch(criteria, nil).Wait()
	if errorValue != nil {
		return nil, errorValue
	}
	return MessagePageUIDs(searchData.AllUIDs(), input.Limit+1), nil
}

func backwardWindowUIDs(client *imapclient.Client, selectedMailbox *imap.SelectData, input MessageListRequest) ([]imap.UID, error) {
	upper := maximumSearchUID(selectedMailbox, input)
	if upper == 0 {
		return nil, nil
	}
	needed := input.Limit + 1
	windowSize := uint32(input.Limit * 8)
	if windowSize < initialBackwardUIDWindow {
		windowSize = initialBackwardUIDWindow
	}
	collected := make([]imap.UID, 0, needed)
	for upper > 0 && len(collected) < needed {
		lower := uint32(1)
		if upper > windowSize {
			lower = upper - windowSize + 1
		}
		uidSet := imap.UIDSet{}
		uidSet.AddRange(imap.UID(lower), imap.UID(upper))
		searchData, errorValue := client.UIDSearch(&imap.SearchCriteria{UID: []imap.UIDSet{uidSet}}, nil).Wait()
		if errorValue != nil {
			return nil, errorValue
		}
		collected = append(collected, searchData.AllUIDs()...)
		if lower == 1 {
			break
		}
		upper = lower - 1
		if windowSize < (^uint32(0))/8 {
			windowSize *= 8
		} else {
			windowSize = upper
		}
	}
	return MessagePageUIDs(collected, needed), nil
}

func maximumSearchUID(selectedMailbox *imap.SelectData, input MessageListRequest) uint32 {
	maximumUID := uint32(selectedMailbox.UIDNext)
	if maximumUID > 0 {
		maximumUID--
	}
	if input.BeforeUID > 0 && (maximumUID == 0 || input.BeforeUID <= maximumUID) {
		maximumUID = input.BeforeUID - 1
	}
	return maximumUID
}

func messageSearchCriteria(selectedMailbox *imap.SelectData, input MessageListRequest) *imap.SearchCriteria {
	criteria := &imap.SearchCriteria{}
	if strings.TrimSpace(input.Query) != "" {
		criteria.Text = []string{strings.TrimSpace(input.Query)}
	}
	if input.UnreadOnly {
		criteria.NotFlag = []imap.Flag{imap.FlagSeen}
	}
	maximumUID := maximumSearchUID(selectedMailbox, input)
	if maximumUID > 0 {
		uidSet := imap.UIDSet{}
		uidSet.AddRange(imap.UID(1), imap.UID(maximumUID))
		criteria.UID = []imap.UIDSet{uidSet}
	}
	return criteria
}

func MessagePageUIDs(uids []imap.UID, limit int) []imap.UID {
	if len(uids) == 0 || limit <= 0 {
		return nil
	}
	sort.Slice(uids, func(firstIndex int, secondIndex int) bool {
		return uids[firstIndex] > uids[secondIndex]
	})
	if len(uids) > limit {
		return uids[:limit]
	}
	return uids
}

func VisibleMessageUIDs(uids []imap.UID, limit int) ([]imap.UID, bool) {
	if len(uids) <= limit {
		return uids, false
	}
	return uids[:limit], true
}

func NextMessageCursor(input MessageListRequest, uids []imap.UID, hasMoreMessages bool) string {
	if !hasMoreMessages || len(uids) == 0 || input.Limit <= 0 {
		return ""
	}
	oldestUID := uids[len(uids)-1]
	if oldestUID <= 1 {
		return ""
	}
	return EncodeMessageCursor(input, uint32(oldestUID))
}

func containsFlag(flags []imap.Flag, flag imap.Flag) bool {
	for _, value := range flags {
		if value == flag {
			return true
		}
	}
	return false
}

func containsMailboxAttribute(attributes []imap.MailboxAttr, attribute imap.MailboxAttr) bool {
	for _, value := range attributes {
		if strings.EqualFold(string(value), string(attribute)) {
			return true
		}
	}
	return false
}

func storeFlag(client *imapclient.Client, uid uint32, flag imap.Flag, enabled bool) error {
	operation := imap.StoreFlagsDel
	if enabled {
		operation = imap.StoreFlagsAdd
	}
	return client.Store(imap.UIDSetNum(imap.UID(uid)), &imap.StoreFlags{
		Op:     operation,
		Silent: true,
		Flags:  []imap.Flag{flag},
	}, nil).Close()
}
