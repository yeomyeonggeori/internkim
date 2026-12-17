//go:build !unix

package externalplugin

import (
	"os"
	"syscall"
)

type fetchAccount struct{}

func fetchAccountNamed(string) (fetchAccount, error) {
	return fetchAccount{}, nil
}

func (account fetchAccount) temporaryDirectory(pattern string) (string, error) {
	return os.MkdirTemp("", pattern)
}

func (account fetchAccount) processAttributes() *syscall.SysProcAttr {
	return &syscall.SysProcAttr{}
}
