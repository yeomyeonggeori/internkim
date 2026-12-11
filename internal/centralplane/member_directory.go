package centralplane

import (
	"slices"
	"sync"
	"time"
)

const memberDirectoryLifetime = time.Minute

type heldDirectory struct {
	mutex      sync.Mutex
	fetching   sync.Mutex
	members    []Member
	heldUntil  time.Time
	generation uint64
}

func (directory *heldDirectory) current(now time.Time) ([]Member, bool) {
	directory.mutex.Lock()
	defer directory.mutex.Unlock()
	if !now.Before(directory.heldUntil) {
		return nil, false
	}
	return slices.Clone(directory.members), true
}

func (directory *heldDirectory) currentGeneration() uint64 {
	directory.mutex.Lock()
	defer directory.mutex.Unlock()
	return directory.generation
}

func (directory *heldDirectory) keep(members []Member, fetchedInGeneration uint64, heldUntil time.Time) {
	directory.mutex.Lock()
	defer directory.mutex.Unlock()
	if directory.generation != fetchedInGeneration {
		return
	}
	directory.members = slices.Clone(members)
	directory.heldUntil = heldUntil
}

func (directory *heldDirectory) forget() {
	directory.mutex.Lock()
	defer directory.mutex.Unlock()
	directory.members = nil
	directory.heldUntil = time.Time{}
	directory.generation++
}
