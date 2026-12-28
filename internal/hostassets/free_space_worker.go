//go:build js

package hostassets

import "errors"

func freeBytesAt(string) (uint64, error) {
	return 0, errors.New("a Worker has no disk to keep large files on")
}
