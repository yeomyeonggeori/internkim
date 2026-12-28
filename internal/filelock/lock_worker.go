//go:build js

package filelock

import "os"

func Wait(*os.File) error {
	return nil
}

func Try(*os.File) error {
	return nil
}
