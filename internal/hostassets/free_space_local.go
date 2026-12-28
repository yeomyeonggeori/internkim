//go:build !js

package hostassets

import (
	"fmt"

	"golang.org/x/sys/unix"
)

func freeBytesAt(path string) (uint64, error) {
	filesystem := unix.Statfs_t{}
	if errorValue := unix.Statfs(path, &filesystem); errorValue != nil {
		return 0, fmt.Errorf("read how much space %s has free: %w", path, errorValue)
	}
	return filesystem.Bavail * uint64(filesystem.Bsize), nil
}
