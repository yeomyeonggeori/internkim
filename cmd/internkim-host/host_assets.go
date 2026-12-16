package main

import (
	"context"
	"errors"
	"flag"
	"os"
	"os/signal"
	"syscall"

	"github.com/yeomyeonggeori/internkim/internal/hostassets"
	"github.com/yeomyeonggeori/internkim/internal/runtime/blueclaw"
)

func runHostAssets(arguments []string) error {
	flags := flag.NewFlagSet("host-assets", flag.ContinueOnError)
	storePath := flags.String("store", "", "the directory the host's large files are kept in")
	version := flags.String("version", thisBoxRelease(), "the host version whose files this keeps")
	if errorValue := flags.Parse(arguments); errorValue != nil {
		return errorValue
	}
	if *storePath == "" {
		return errors.New("host-assets keeps its files in the directory -store names, and none was named")
	}
	if *version == "" {
		return errors.New("this build names no host version, so host-assets cannot say whose files it keeps; pass -version")
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	keeper := hostassets.Keeper{
		StorePath:    *storePath,
		Version:      *version,
		Assets:       blueclaw.HostAssets(),
		VersionsKept: blueclaw.HostVersionsKept,
	}
	return keeper.Run(ctx)
}
