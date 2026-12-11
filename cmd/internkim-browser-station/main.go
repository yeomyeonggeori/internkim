package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"os"
	"os/signal"
	"syscall"

	"github.com/yeomyeonggeori/internkim/internal/browser"
	"github.com/yeomyeonggeori/internkim/internal/browserstation"
)

type stationSettings struct {
	browsers         browser.DeviceBrowserSettings
	agentBrowserPath string
}

func main() {
	if errorValue := run(os.Args[1:]); errorValue != nil {
		fmt.Fprintln(os.Stderr, "internkim-browser-station:", errorValue)
		os.Exit(1)
	}
}

func run(arguments []string) error {
	settings, errorValue := settingsFrom(arguments)
	if errorValue != nil {
		return errorValue
	}
	signalled, stopListening := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stopListening()
	browsers := browser.NewDeviceBrowsers(settings.browsers)
	tidying, stopTidying := context.WithCancel(context.Background())
	defer stopTidying()
	go browsers.KeepTidy(tidying)
	stations := browserstation.Pool{Browsers: browsers, Guards: &browserstation.RequestGuards{}, AgentBrowserPath: settings.agentBrowserPath}
	defer stations.Stop()
	return browserstation.Serve(signalled, os.Stdin, os.Stdout, stations)
}

func settingsFrom(arguments []string) (stationSettings, error) {
	flags := flag.NewFlagSet("internkim-browser-station", flag.ContinueOnError)
	stateDirectory := flags.String("state-directory", "", "the directory that keeps each requester's browser profile, sign-ins included")
	moliPath := flags.String("moli", "", "the Moli executable")
	agentBrowserPath := flags.String("agent-browser", "", "the agent-browser executable")
	firstPort := flags.Int("first-port", browser.DeviceBrowsersFirstPort, "the DevTools port of the first browser; each further browser takes the next free one")
	if errorValue := flags.Parse(arguments); errorValue != nil {
		return stationSettings{}, errorValue
	}
	if *stateDirectory == "" || *moliPath == "" || *agentBrowserPath == "" {
		return stationSettings{}, errors.New("--state-directory, --moli and --agent-browser are required")
	}
	return stationSettings{
		browsers:         browser.DeviceBrowserSettings{ExecutablePath: *moliPath, StateDirectory: *stateDirectory, FirstPort: *firstPort},
		agentBrowserPath: *agentBrowserPath,
	}, nil
}
