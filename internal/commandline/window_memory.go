package commandline

import "sync"

const longestObservedWindowMemory = 256

type observedSnapshot struct {
	owner      string
	snapshotID string
}

type ObservedWindows struct {
	mutex           sync.Mutex
	scopeBySnapshot map[observedSnapshot]Scope
	oldestFirst     []observedSnapshot
}

func (observed *ObservedWindows) ScopeOf(owner string, snapshotID string) Scope {
	if observed == nil {
		return Scope{}
	}
	observed.mutex.Lock()
	defer observed.mutex.Unlock()
	return observed.scopeBySnapshot[observedSnapshot{owner, snapshotID}]
}

func (observed *ObservedWindows) Remember(owner string, snapshotID string, scope Scope) {
	if observed == nil || snapshotID == "" || scope == (Scope{}) {
		return
	}
	observed.mutex.Lock()
	defer observed.mutex.Unlock()
	snapshot := observedSnapshot{owner, snapshotID}
	if _, isRemembered := observed.scopeBySnapshot[snapshot]; isRemembered {
		return
	}
	if observed.scopeBySnapshot == nil {
		observed.scopeBySnapshot = map[observedSnapshot]Scope{}
	}
	observed.scopeBySnapshot[snapshot] = scope
	observed.oldestFirst = append(observed.oldestFirst, snapshot)
	if len(observed.oldestFirst) > longestObservedWindowMemory {
		delete(observed.scopeBySnapshot, observed.oldestFirst[0])
		observed.oldestFirst = observed.oldestFirst[1:]
	}
}
