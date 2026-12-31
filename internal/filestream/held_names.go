package filestream

import (
	"io/fs"
	"path"
	"strings"

	"github.com/yeomyeonggeori/internkim/internal/hostbackup"
)

type heldNames map[string]int64

func namesHeldBy(entries []Entry) (heldNames, bool) {
	held, namedAt, removedAt := heldNames{}, map[string]int{}, map[string]int{}
	for index, entry := range entries {
		if entry.Names == nil {
			return nil, false
		}
		for _, name := range entry.Removed {
			removedAt[name] = index + 1
		}
		for _, archived := range entry.Names {
			namedAt[archived.Name], held[archived.Name] = index+1, archived.ModifiedAt
		}
	}
	for name, lastNamedAt := range namedAt {
		if isRemovedAfter(lastNamedAt, name, removedAt) {
			delete(held, name)
		}
	}
	return held, true
}

func isRemovedAfter(lastNamedAt int, name string, removedAt map[string]int) bool {
	for holding := name; strings.Contains(holding, "/"); holding = path.Dir(holding) {
		if removedAt[holding] > lastNamedAt {
			return true
		}
	}
	return false
}

func (held heldNames) has(name string) bool {
	_, isHeld := held[name]
	return isHeld
}

func (held heldNames) hasAnotherFileAs(name string, information fs.FileInfo) bool {
	return information.Mode().IsRegular() && held.has(name) && held[name] != hostbackup.ModifiedAtSecond(information)
}
