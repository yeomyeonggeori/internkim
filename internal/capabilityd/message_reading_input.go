package capabilityd

import (
	"errors"
	"time"
)

func refusedMessageReading(input platformMessageSearchInput) error {
	readsKnownMessages := len(input.MessageIDs) > 0
	if input.ThreadRootsOnly && (readsKnownMessages || input.ThreadMessageID != "" || input.ChangedSince != "" || len(input.Queries) > 0) {
		return errors.New("threadRootsOnly lists the messages that start threads; it goes with a conversation, authoredBy, limit and cursor alone")
	}
	if readsKnownMessages && (input.ThreadMessageID != "" || input.ChangedSince != "") {
		return errors.New("messageIDs reads exactly those messages; give no threadMessageID and no changedSince with it")
	}
	if input.ChangedSince == "" {
		return nil
	}
	if _, errorValue := time.Parse(time.RFC3339, input.ChangedSince); errorValue != nil {
		return errors.New("changedSince must be an RFC 3339 time, such as 2026-01-05T09:00:00Z")
	}
	return nil
}
