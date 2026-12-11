package filestream

import "sync"

type EntriesRead struct {
	mutex   sync.Mutex
	entries map[int64]Entry
}

func NewEntriesRead() *EntriesRead {
	return &EntriesRead{entries: map[int64]Entry{}}
}

func (read *EntriesRead) entry(sequence int64) (Entry, bool) {
	if read == nil {
		return Entry{}, false
	}
	read.mutex.Lock()
	defer read.mutex.Unlock()
	entry, isRead := read.entries[sequence]
	return entry, isRead
}

func (read *EntriesRead) keep(entry Entry) {
	if read == nil {
		return
	}
	read.mutex.Lock()
	defer read.mutex.Unlock()
	read.entries[entry.Sequence] = entry
}

func (read *EntriesRead) forgetThrough(applied int64) {
	if read == nil {
		return
	}
	read.mutex.Lock()
	defer read.mutex.Unlock()
	for sequence := range read.entries {
		if sequence <= applied {
			delete(read.entries, sequence)
		}
	}
}
