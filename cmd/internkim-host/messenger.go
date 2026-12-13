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

const (
	listedChannelNamesBudget = time.Minute
	filledPartitionBudget    = time.Minute
)

func runMessenger(arguments []string) error {
	if len(arguments) == 0 {
		return errors.New("messenger takes the relay program to start, then its arguments")
	}
	giveListedChannelsDistinctNames()
	closeTheFilledCatchAllPartition()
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

func closeTheFilledCatchAllPartition() {
	ctx, cancel := context.WithTimeout(context.Background(), filledPartitionBudget)
	defer cancel()
	closed, errorValue := companyhost.CloseTheFilledCatchAllPartition(ctx, os.Getenv("DATABASE_URL"))
	if errorValue != nil {
		log.Printf("starting the relay with its message partitions as they were: %v", errorValue)
		return
	}
	if closed != nil {
		log.Printf("closed the filled message partition as %s, until %s, so the relay makes the months after it", closed.Name, closed.Until.Format(time.DateOnly))
	}
}
