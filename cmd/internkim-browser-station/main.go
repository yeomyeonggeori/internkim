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
	stations := browserstation.Pool{Browsers: browsers, AgentBrowserPath: settings.agentBrowserPath, Desks: &browserstation.Desks{}}
	defer stations.Stop()
	return browserstation.Serve(signalled, os.Stdin, os.Stdout, stations)
}

func settingsFrom(arguments []string) (stationSettings, error) {
	flags := flag.NewFlagSet("internkim-browser-station", flag.ContinueOnError)
	stateDirectory := flags.String("state-directory", "", "the directory that keeps each requester's browser profile, sign-ins included")
	moliPath := flags.String("moli", "", "the Moli executable")
	chromePath := flags.String("chrome", "", "a Chrome executable; when named, each requester's browser is a window of it, kept minimized while the agent works and brought forward when a step is handed to them, instead of Moli")
	agentBrowserPath := flags.String("agent-browser", "", "the agent-browser executable")
	firstPort := flags.Int("first-port", browser.DeviceBrowsersFirstPort, "the DevTools port of the first browser; each further browser takes the next free one")
	if errorValue := flags.Parse(arguments); errorValue != nil {
		return stationSettings{}, errorValue
	}
	if *stateDirectory == "" || *moliPath == "" || *agentBrowserPath == "" {
		return stationSettings{}, errors.New("--state-directory, --moli and --agent-browser are required")
	}
	browsers := browser.DeviceBrowserSettings{Kind: browser.MoliBrowser, ExecutablePath: *moliPath, StateDirectory: *stateDirectory, FirstPort: *firstPort}
	if *chromePath != "" {
		browsers.Kind, browsers.ExecutablePath = browser.ChromeBrowser, *chromePath
	}
	return stationSettings{browsers: browsers, agentBrowserPath: *agentBrowserPath}, nil
}
