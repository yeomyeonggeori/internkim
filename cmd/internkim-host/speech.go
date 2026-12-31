package main

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"log"
	"net"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/hostassets"
	"github.com/yeomyeonggeori/internkim/internal/runtime/blueclaw"
)

const (
	speechModelsPollInterval          = 10 * time.Second
	speechModelIdleUnloadMilliseconds = 600000
	speechRequestBodyLimitBytes       = 25 << 20
	speechDeviceListingLimit          = time.Minute
	speechBackendWithoutGPU           = "cpu"
)

type speechServerConfiguration struct {
	Host                   string                   `json:"host"`
	Port                   int                      `json:"port"`
	Backend                string                   `json:"backend"`
	Threads                int                      `json:"threads"`
	LazyLoad               bool                     `json:"lazy_load"`
	IdleUnloadMilliseconds int                      `json:"idle_unload_ms"`
	ServesItsWebInterface  bool                     `json:"ui"`
	LogsRequestBodies      bool                     `json:"log_request_body"`
	RequestBodyLimitBytes  int                      `json:"max_request_body_bytes"`
	Models                 []speechServerModelEntry `json:"models"`
}

type speechServerModelEntry struct {
	ID                 string             `json:"id"`
	Family             string             `json:"family"`
	Path               string             `json:"path"`
	Task               string             `json:"task"`
	Mode               string             `json:"mode"`
	DefaultVoicePreset *speechVoicePreset `json:"default_voice_preset,omitempty"`
}

type speechVoicePreset struct {
	VoiceID string `json:"voice_id"`
}

type speechServerDevice struct {
	Backend string `json:"backend"`
	Type    string `json:"type"`
}

func runSpeech(arguments []string) error {
	flags := flag.NewFlagSet("speech", flag.ContinueOnError)
	storePath := flags.String("store", "", "the directory host-assets keeps the speech models in")
	serverPath := flags.String("server", "", "the audiocpp_server program to start once the models are present")
	listenAddress := flags.String("listen", blueclaw.SpeechListenAddress, "the loopback address the speech server answers on")
	if errorValue := flags.Parse(arguments); errorValue != nil {
		return errorValue
	}
	if *storePath == "" || *serverPath == "" {
		return errors.New("speech takes -store, where the models are kept, and -server, the audiocpp_server to start")
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	modelPaths, errorValue := waitForTheSpeechModels(ctx, *storePath)
	if errorValue != nil {
		return errorValue
	}
	backend := speechBackendOf(ctx, *serverPath)
	if ctx.Err() != nil {
		return ctx.Err()
	}
	configuration, errorValue := speechServerConfigurationFor(modelPaths, *listenAddress, backend, runtime.NumCPU())
	if errorValue != nil {
		return errorValue
	}
	configurationPath, errorValue := writeSpeechServerConfiguration(configuration)
	if errorValue != nil {
		return errorValue
	}
	return syscall.Exec(*serverPath, []string{*serverPath, "--config", configurationPath}, os.Environ())
}

func waitForTheSpeechModels(ctx context.Context, storePath string) (map[string]string, error) {
	hasSaidItWaits := false
	for {
		modelPaths, missing := presentSpeechModels(storePath)
		if len(missing) == 0 {
			return modelPaths, nil
		}
		if !hasSaidItWaits {
			log.Printf("waiting for %s in %s, which %s fetches", strings.Join(missing, " and "), storePath, blueclaw.HostAssetsServiceName)
			hasSaidItWaits = true
		}
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-time.After(speechModelsPollInterval):
		}
	}
}

func presentSpeechModels(storePath string) (map[string]string, []string) {
	modelPaths := map[string]string{}
	missing := []string{}
	for _, asset := range blueclaw.HostAssetsFor(blueclaw.HostAssetPurposeSpeech) {
		path, isPresent := hostassets.PresentBlobPath(storePath, asset)
		if !isPresent {
			missing = append(missing, asset.Name)
			continue
		}
		modelPaths[asset.Name] = path
	}
	return modelPaths, missing
}

func speechServerConfigurationFor(modelPaths map[string]string, listenAddress string, backend string, threads int) (speechServerConfiguration, error) {
	host, portText, errorValue := net.SplitHostPort(listenAddress)
	if errorValue != nil {
		return speechServerConfiguration{}, fmt.Errorf("the speech server's address %q is not host:port: %w", listenAddress, errorValue)
	}
	port, errorValue := strconv.Atoi(portText)
	if errorValue != nil {
		return speechServerConfiguration{}, fmt.Errorf("the speech server's port %q is not a number: %w", portText, errorValue)
	}
	return speechServerConfiguration{
		Host:                   host,
		Port:                   port,
		Backend:                backend,
		Threads:                threads,
		LazyLoad:               true,
		IdleUnloadMilliseconds: speechModelIdleUnloadMilliseconds,
		RequestBodyLimitBytes:  speechRequestBodyLimitBytes,
		Models:                 speechServerModelEntries(modelPaths),
	}, nil
}

func speechBackendOf(ctx context.Context, serverPath string) string {
	devices, errorValue := speechServerDevices(ctx, serverPath)
	if errorValue != nil {
		log.Printf("speech runs on the CPU, because %s could not list its devices: %v", serverPath, errorValue)
		return speechBackendWithoutGPU
	}
	for _, device := range devices {
		if device.Type == "gpu" || device.Type == "igpu" {
			return device.Backend
		}
	}
	return speechBackendWithoutGPU
}

func speechServerDevices(ctx context.Context, serverPath string) ([]speechServerDevice, error) {
	ctx, cancel := context.WithTimeout(ctx, speechDeviceListingLimit)
	defer cancel()
	command := exec.CommandContext(ctx, serverPath, "--list-devices", "--json")
	command.Stderr = os.Stderr
	listing, errorValue := command.Output()
	if errorValue != nil {
		return nil, errorValue
	}
	var document struct {
		Devices []speechServerDevice `json:"devices"`
	}
	errorValue = json.Unmarshal(listing, &document)
	return document.Devices, errorValue
}

func speechServerModelEntries(modelPaths map[string]string) []speechServerModelEntry {
	entries := []speechServerModelEntry{}
	for _, model := range blueclaw.SpeechServerModels() {
		entry := speechServerModelEntry{ID: model.ID, Family: model.Family, Path: modelPaths[model.AssetName], Task: model.Task, Mode: "offline"}
		if model.DefaultVoice != "" {
			entry.DefaultVoicePreset = &speechVoicePreset{VoiceID: model.DefaultVoice}
		}
		entries = append(entries, entry)
	}
	return entries
}

func writeSpeechServerConfiguration(configuration speechServerConfiguration) (string, error) {
	document, errorValue := json.MarshalIndent(configuration, "", "  ")
	if errorValue != nil {
		return "", errorValue
	}
	directoryPath, errorValue := os.MkdirTemp("", "internkim-speech-")
	if errorValue != nil {
		return "", errorValue
	}
	path := filepath.Join(directoryPath, "server.json")
	return path, os.WriteFile(path, document, 0o600)
}
