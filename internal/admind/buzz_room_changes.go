package admind

import (
	"context"
	"log"
	"time"
)

const joiningNoticePruneInterval = 2 * time.Minute

func (service *Service) startJoiningNoticePruning(ctx context.Context) {
	if !service.canWriteToBuzzRelay() {
		return
	}
	go func() {
		ticker := time.NewTicker(joiningNoticePruneInterval)
		defer ticker.Stop()
		for {
			service.withinASweepBudget(ctx, service.keepJoiningNoticesFromEatingTheWindow)
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
			}
		}
	}()
}

// A timeline shows fifty rows and a joining announcement takes one of them, so
// a room that gained members faster than it gained messages shows nobody's
// words. The relay writes an announcement for every add it is asked to make
// and has no opinion about how many a room should keep.
const joiningNoticesARoomKeeps = 10

func (service *Service) keepJoiningNoticesFromEatingTheWindow(ctx context.Context) {
	relay, errorValue := service.buzzDatabase()
	if errorValue != nil {
		log.Printf("joining notices could not be counted: %v", errorValue)
		return
	}

	result, errorValue := relay.ExecContext(ctx, `
DELETE FROM events WHERE kind = 40099 AND id IN (
  SELECT id FROM (
    SELECT id, row_number() OVER (PARTITION BY channel_id ORDER BY created_at DESC, id ASC) AS place
    FROM events WHERE kind = 40099
  ) ranked WHERE place > $1
)`, joiningNoticesARoomKeeps)
	if errorValue != nil {
		log.Printf("joining notices could not be pruned: %v", errorValue)
		return
	}
	if removed, _ := result.RowsAffected(); removed > 0 {
		log.Printf("joining notices beyond the newest %d in a room: %d taken back", joiningNoticesARoomKeeps, removed)
	}
}
