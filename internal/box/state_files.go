package box

import (
	"errors"
	"os"
	"path/filepath"
)

func (daemon Daemon) statePath(name string) string {
	return filepath.Join(daemon.Places.StateDirectoryPath, name)
}

func removeIfPresent(path string) error {
	errorValue := os.Remove(path)
	if errors.Is(errorValue, os.ErrNotExist) {
		return nil
	}
	return errorValue
}
