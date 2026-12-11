package offsite

import (
	"strings"
	"sync"
	"time"
)

type Listings struct {
	mutex  sync.Mutex
	newest map[string]time.Time
}

func (listings *Listings) saw(prefix string, objects []StoredObject) {
	if listings == nil {
		return
	}
	folder := logFolderOf(prefix)
	listings.mutex.Lock()
	defer listings.mutex.Unlock()
	if listings.newest == nil {
		listings.newest = map[string]time.Time{}
	}
	newest := listings.newest[folder]
	for _, object := range objects {
		if object.CreatedAt.After(newest) {
			newest = object.CreatedAt
		}
	}
	listings.newest[folder] = newest
}

func (listings *Listings) NewestIn(folders []string) (time.Time, bool) {
	listings.mutex.Lock()
	defer listings.mutex.Unlock()
	var newest time.Time
	for _, folder := range folders {
		listed, isListed := listings.newest[folder]
		if !isListed {
			return time.Time{}, false
		}
		if listed.After(newest) {
			newest = listed
		}
	}
	return newest, true
}

func logFolderOf(prefix string) string {
	parts := strings.SplitN(prefix, "/", 3)
	if len(parts) < 2 {
		return prefix
	}
	return parts[1] + "/"
}
