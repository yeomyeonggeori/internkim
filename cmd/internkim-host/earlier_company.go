package main

import (
	"errors"
	"os"

	"github.com/yeomyeonggeori/internkim/internal/companyhost"
)

func forgetEveryCompany() error {
	return errors.Join(forgetTheLiveDatabase(), companyhost.ForgetEveryCompany(thisComputer{}, os.Stdout))
}
