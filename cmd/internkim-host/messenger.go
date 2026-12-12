package main

import (
	"context"
	"errors"
	"log"
	"os"
	"syscall"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/companyhost"
)

const listedChannelNamesBudget = time.Minute

func runMessenger(arguments []string) error {
	if len(arguments) == 0 {
		return errors.New("messenger takes the relay program to start, then its arguments")
	}
	giveListedChannelsDistinctNames()
	return syscall.Exec(arguments[0], arguments, os.Environ())
}

func giveListedChannelsDistinctNames() {
	ctx, cancel := context.WithTimeout(context.Background(), listedChannelNamesBudget)
	defer cancel()
	renames, errorValue := companyhost.GiveListedChannelsDistinctNames(ctx, os.Getenv("DATABASE_URL"))
	if errorValue != nil {
		log.Printf("starting the relay without checking its listed channel names: %v", errorValue)
		return
	}
	for _, rename := range renames {
		log.Printf("renamed listed channel %s from %q to %q, since an older listed channel holds that name and the relay's migration 0083 refuses two", rename.ChannelID, rename.FormerName, rename.Name)
	}
}
