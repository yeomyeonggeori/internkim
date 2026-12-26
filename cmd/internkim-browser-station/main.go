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
	"github.com/yeomyeonggeori/internkim/internal/commandline"
	"github.com/yeomyeonggeori/internkim/internal/desktopstation"
)

type stationSettings struct {
	browsers         browser.DeviceBrowserSettings
	agentBrowserPath string
	agentDesktopPath string
}

type stations struct {
	browsers browserstation.Pool
	desktop  desktopstation.Station
}

func (stations stations) Answer(ctx context.Context, request browserstation.Request) (browserstation.Answer, error) {
	if request.Program != desktopstation.Program {
		return stations.browsers.Answer(ctx, request)
	}
	if stations.desktop.ProgramPath == "" {
		return browserstation.Answer{}, errors.New("this station was given no agent-desktop")
	}
	return stations.desktop.Answer(ctx, request), nil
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
	pool := browserstation.Pool{Browsers: browsers, AgentBrowserPath: settings.agentBrowserPath, Desks: &browserstation.Desks{}}
	defer pool.Stop()
	desktop := desktopstation.Station{ProgramPath: settings.agentDesktopPath, Windows: &commandline.ObservedWindows{}}
	return browserstation.Serve(signalled, os.Stdin, os.Stdout, stations{browsers: pool, desktop: desktop})
}

func settingsFrom(arguments []string) (stationSettings, error) {
	flags := flag.NewFlagSet("internkim-browser-station", flag.ContinueOnError)
	stateDirectory := flags.String("state-directory", "", "the directory that keeps each requester's browser profile, sign-ins included")
	moliPath := flags.String("moli", "", "the Moli executable")
	chromePath := flags.String("chrome", "", "a Chrome executable; when named, each requester's browser is a window of it, kept minimized while the agent works and brought forward when a step is handed to them, instead of Moli")
	agentBrowserPath := flags.String("agent-browser", "", "the agent-browser executable")
	agentDesktopPath := flags.String("agent-desktop", "", "the agent-desktop executable that operates this computer's own apps; without one the station answers no desktop request")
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
	return stationSettings{browsers: browsers, agentBrowserPath: *agentBrowserPath, agentDesktopPath: *agentDesktopPath}, nil
}
