//go:build unix

package externalplugin

import (
	"fmt"
	"os"
	"os/user"
	"strconv"
	"syscall"
)

type fetchAccount struct {
	credential *syscall.Credential
}

func fetchAccountNamed(name string) (fetchAccount, error) {
	if name == "" || os.Geteuid() != 0 {
		return fetchAccount{}, nil
	}
	account, errorValue := user.Lookup(name)
	if errorValue != nil {
		return fetchAccount{}, fmt.Errorf("the account plugins are fetched as: %w", errorValue)
	}
	userID, userError := strconv.ParseUint(account.Uid, 10, 32)
	groupID, groupError := strconv.ParseUint(account.Gid, 10, 32)
	if userError != nil || groupError != nil {
		return fetchAccount{}, fmt.Errorf("the account plugins are fetched as, %s, has a non-numeric id", name)
	}
	return fetchAccount{credential: &syscall.Credential{Uid: uint32(userID), Gid: uint32(groupID), NoSetGroups: true}}, nil
}

func (account fetchAccount) temporaryDirectory(pattern string) (string, error) {
	directory, errorValue := os.MkdirTemp("", pattern)
	if errorValue != nil || account.credential == nil {
		return directory, errorValue
	}
	if errorValue := os.Chown(directory, int(account.credential.Uid), int(account.credential.Gid)); errorValue != nil {
		os.RemoveAll(directory)
		return "", errorValue
	}
	return directory, nil
}

func (account fetchAccount) processAttributes() *syscall.SysProcAttr {
	return &syscall.SysProcAttr{Credential: account.credential}
}
