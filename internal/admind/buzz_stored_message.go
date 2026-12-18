package admind

import (
	"context"
	"errors"
	"time"

	nostr "github.com/nbd-wtf/go-nostr"
)

const (
	relayStoredEventsTimeout   = 7 * time.Second
	groupAdministratorsKind    = 39001
	groupAdministratorTagWidth = 3
)

func storedMessage(ctx context.Context, relay *nostr.Relay, eventID string) (*nostr.Event, bool, error) {
	events, errorValue := storedEventsMatching(ctx, relay, nostr.Filter{IDs: []string{eventID}, Limit: 1})
	if errorValue != nil {
		return nil, false, errorValue
	}
	for _, event := range events {
		if event.ID == eventID {
			return event, true, nil
		}
	}
	return nil, false, nil
}

func messageWasDeleted(ctx context.Context, relay *nostr.Relay, channelID string, eventID string) (bool, error) {
	deletes, errorValue := storedEventsMatching(ctx, relay, nostr.Filter{
		Kinds: []int{buzzDeleteMessageKind},
		Tags:  nostr.TagMap{"h": []string{channelID}, "e": []string{eventID}},
		Limit: 1,
	})
	if errorValue != nil {
		return false, errorValue
	}
	return len(deletes) > 0, nil
}

// conversationAdministratorKeys answers the keys the relay lists as owners or
// administrators of a conversation in its NIP-29 kind 39001 event. A
// conversation the relay publishes no such event for, or one the reader may
// not see, has none.
func conversationAdministratorKeys(ctx context.Context, relay *nostr.Relay, channelID string) ([]string, error) {
	events, errorValue := storedEventsMatching(ctx, relay, nostr.Filter{
		Kinds: []int{groupAdministratorsKind},
		Tags:  nostr.TagMap{"d": []string{channelID}},
	})
	if errorValue != nil {
		return nil, errorValue
	}
	keys := []string{}
	for _, event := range events {
		for _, tag := range event.Tags {
			if len(tag) >= groupAdministratorTagWidth && tag[0] == "p" && isElevatedBuzzRole(tag[2]) {
				keys = append(keys, tag[1])
			}
		}
	}
	return keys, nil
}

// storedEventsMatching answers what the relay holds, and only once it said it
// has sent all of it. go-nostr's QuerySync answers a timeout with whatever it
// had gathered, which would read a relay that never answered as one holding
// nothing.
func storedEventsMatching(ctx context.Context, relay *nostr.Relay, filter nostr.Filter) ([]*nostr.Event, error) {
	queryContext, cancel := context.WithTimeout(ctx, relayStoredEventsTimeout)
	defer cancel()
	subscription, errorValue := relay.Subscribe(queryContext, nostr.Filters{filter})
	if errorValue != nil {
		return nil, errorValue
	}
	defer subscription.Unsub()
	events := []*nostr.Event{}
	for {
		select {
		case event, isOpen := <-subscription.Events:
			if !isOpen {
				return nil, errors.New("the relay ended the query before it said it was done")
			}
			events = append(events, event)
		case <-subscription.EndOfStoredEvents:
			return events, nil
		case reason := <-subscription.ClosedReason:
			return nil, errors.New("the relay closed the query: " + reason)
		case <-queryContext.Done():
			return nil, queryContext.Err()
		}
	}
}
