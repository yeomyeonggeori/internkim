package filestream

import (
	"fmt"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"strings"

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

func (change Change) lstat() (fs.FileInfo, error) {
	holding := change.Root.Path
	components := strings.Split(change.Relative, "/")
	for _, component := range components[:len(components)-1] {
		holding = filepath.Join(holding, component)
		information, errorValue := os.Lstat(holding)
		if errorValue != nil {
			return nil, errorValue
		}
		if !information.IsDir() {
			return nil, fmt.Errorf("%s is not a directory, so nothing is in it: %w", holding, fs.ErrNotExist)
		}
	}
	return os.Lstat(change.filePath())
}

func (change Change) toTheWholeDatabase() Change {
	databasePath, isPart := hostbackup.DatabaseItIsPartOf(change.filePath())
	if !isPart {
		return change
	}
	return Change{Root: change.Root, Relative: path.Join(path.Dir(change.Relative), filepath.Base(databasePath))}
}
