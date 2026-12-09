package walstream

import (
	"os"
	"path/filepath"
	"syscall"
)

func writeOwnedLikeItsDirectory(filePath string, contents []byte) error {
	if errorValue := os.WriteFile(filePath, contents, dataFileMode); errorValue != nil {
		return errorValue
	}
	return ownLikeItsDirectory(filePath)
}

func ownLikeItsDirectory(filePath string) error {
	directory, errorValue := os.Stat(filepath.Dir(filePath))
	if errorValue != nil {
		return errorValue
	}
	owner, isUnix := directory.Sys().(*syscall.Stat_t)
	if !isUnix {
		return nil
	}
	return os.Lchown(filePath, int(owner.Uid), int(owner.Gid))
}
