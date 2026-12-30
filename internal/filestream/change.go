package filestream

import (
	"path"
	"path/filepath"

	"github.com/yeomyeonggeori/internkim/internal/hostbackup"
)

type Change struct {
	Root       hostbackup.FileRoot
	Relative   string
	IsOverflow bool
}

func (change Change) archivedName() string {
	return change.Root.Role + "/" + change.Relative
}

func (change Change) filePath() string {
	return filepath.Join(change.Root.Path, filepath.FromSlash(change.Relative))
}

func (change Change) toTheWholeDatabase() Change {
	databasePath, isPart := hostbackup.DatabaseItIsPartOf(change.filePath())
	if !isPart {
		return change
	}
	return Change{Root: change.Root, Relative: path.Join(path.Dir(change.Relative), filepath.Base(databasePath))}
}
