package box

import (
	"fmt"
	"os"
	"path/filepath"

	"github.com/yeomyeonggeori/internkim/internal/filelock"
)

const installLockFileName = "install.lock"

func holdingTheInstallLock(stateDirectoryPath string, install func() error) error {
	lockPath := filepath.Join(stateDirectoryPath, installLockFileName)
	lock, errorValue := os.OpenFile(lockPath, os.O_CREATE|os.O_RDWR, 0o600)
	if errorValue != nil {
		return fmt.Errorf("opening the install lock at %s: %w", lockPath, errorValue)
	}
	defer lock.Close()
	if errorValue := filelock.Wait(lock); errorValue != nil {
		return fmt.Errorf("waiting for the install lock at %s: %w", lockPath, errorValue)
	}
	return install()
}
