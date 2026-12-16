package main

import (
	"encoding/json"
	"flag"
	"fmt"
	"os"
	"strings"

	"github.com/yeomyeonggeori/internkim/internal/capabilityd"
	"github.com/yeomyeonggeori/internkim/internal/modelladder"
)

func main() {
	defaultConfiguration := capabilityd.DefaultConfiguration()
	configuration := capabilityd.Configuration{}
	flag.StringVar(&configuration.SocketPath, "socket", defaultConfiguration.SocketPath, "capability socket path")
	flag.StringVar(&configuration.OpenRouterKeyPath, "openrouter-key", defaultConfiguration.OpenRouterKeyPath, "OpenRouter key path")
	flag.StringVar(&configuration.BlueclawBaseURL, "blueclaw-url", defaultConfiguration.BlueclawBaseURL, "Blueclaw base URL")
	flag.StringVar(&configuration.OpenRouterBaseURL, "openrouter-url", defaultConfiguration.OpenRouterBaseURL, "OpenRouter-compatible chat completion URL")
	flag.StringVar(&configuration.OpenRouterModel, "openrouter-model", defaultConfiguration.OpenRouterModel, "OpenRouter chat model")
	flag.BoolVar(&configuration.ForceOpenRouterModel, "force-openrouter-model", defaultConfiguration.ForceOpenRouterModel, "force OpenRouter requests to use --openrouter-model")
	flag.StringVar(&configuration.OpenRouterGatewaySecretPath, "openrouter-gateway-secret", defaultConfiguration.OpenRouterGatewaySecretPath, "OpenRouter gateway shared secret path")
	flag.StringVar(&configuration.OpenRouterGatewaySecretHeader, "openrouter-gateway-secret-header", defaultConfiguration.OpenRouterGatewaySecretHeader, "OpenRouter gateway shared secret header")
	flag.StringVar(&configuration.EmbeddingServerURL, "embedding-url", defaultConfiguration.EmbeddingServerURL, "base URL of the llama.cpp server that answers every embedding")
	flag.StringVar(&configuration.SpeechServerURL, "speech-url", defaultConfiguration.SpeechServerURL, "base URL of the audio.cpp server that speaks text and transcribes speech")
	flag.StringVar(&configuration.HostAssetStorePath, "host-asset-store", defaultConfiguration.HostAssetStorePath, "directory where the host keeps the large files its package does not carry, and their status")
	flag.StringVar(&configuration.BlueclawWorkspacePath, "blueclaw-workspace", defaultConfiguration.BlueclawWorkspacePath, "Blueclaw host workspace path")
	flag.StringVar(&configuration.AdmindBaseURL, "admind-url", defaultConfiguration.AdmindBaseURL, "admind base URL, which holds the seed a message is signed with")
	flag.StringVar(&configuration.AdmindSocketPath, "admind-socket", defaultConfiguration.AdmindSocketPath, "admind requester socket, the only door that honours an asserted requester")
	flag.StringVar(&configuration.ChatdEndpoint, "chatd-endpoint", defaultConfiguration.ChatdEndpoint, "chatd base URL for platform message delivery")
	flag.StringVar(&configuration.ChatdPlatform, "chatd-platform", defaultConfiguration.ChatdPlatform, "platform name chatd serves for message delivery")
	flag.StringVar(&configuration.ServiceTokenPath, "service-token", defaultConfiguration.ServiceTokenPath, "file holding the token chatd asks of every host service")
	flag.StringVar(&configuration.FileReadPythonPath, "file-read-python", defaultConfiguration.FileReadPythonPath, "Python executable for file_read conversions")
	flag.StringVar(&configuration.AgentBrowserPath, "agent-browser", defaultConfiguration.AgentBrowserPath, "agent-browser executable path")
	flag.StringVar(&configuration.DeviceBrowserExecutablePath, "device-browser", defaultConfiguration.DeviceBrowserExecutablePath, "moli executable each requester's device browser runs")
	flag.StringVar(&configuration.DeviceBrowserStateDirectory, "device-browser-state-dir", defaultConfiguration.DeviceBrowserStateDirectory, "directory holding each requester's device browser profile")
	flag.IntVar(&configuration.DeviceBrowserFirstPort, "device-browser-first-port", defaultConfiguration.DeviceBrowserFirstPort, "first loopback port a device browser answers the Chrome DevTools Protocol on")
	flag.IntVar(&configuration.DeviceBrowserCapacity, "device-browser-capacity", defaultConfiguration.DeviceBrowserCapacity, "most device browsers running at once")
	flag.StringVar(&configuration.DeviceBrowserUserName, "device-browser-user", defaultConfiguration.DeviceBrowserUserName, "user a device browser runs as when capabilityd runs as root")
	flag.StringVar(&configuration.PluginFetchAccountName, "plugin-fetch-user", defaultConfiguration.PluginFetchAccountName, "user git runs as to fetch a plugin an administrator installs, when capabilityd runs as root")
	flag.StringVar(&configuration.PluginDirectoryRepository, "plugin-directory-repository", defaultConfiguration.PluginDirectoryRepository, "https address of the git repository whose plugins/ an administrator installs plugins from by name")
	flag.StringVar(&configuration.PluginCheckoutsPath, "plugin-checkouts", "", "root-owned directory every installed plugin is checked out into at its recorded commit, which the agent reads plugin skills from; empty keeps no checkouts")
	flag.StringVar(&configuration.RelayBaseURL, "relay-url", defaultConfiguration.RelayBaseURL, "URL the relay takes local calls on, where a browser hand-over is put to the requester")
	flag.StringVar(&configuration.CentralPlaneURL, "central-plane-url", "", "the company's central plane, which says who pays for the models the model route reaches")
	flag.StringVar(&configuration.CentralPlaneAppURL, "central-plane-app-url", "", "the company's web app, which answers the model calls the company pays for in credits and reads each one's newest input for personal data the masking left")
	flag.StringVar(&configuration.ModelRouteListenAddress, "model-route-listen", "", "loopback address the model route answers on, sending each model call to whoever pays for it now; with --central-plane-url, capabilityd's own model calls go through it too")
	flag.StringVar(&configuration.ExternalServerListenAddress, "external-server-listen", "", "loopback address the agent reaches each installed plugin's servers on, as the requester the relay names")
	flag.String("runtime", "", "ignored; units written before the model route still pass it, and an undefined flag stops the daemon")
	flag.BoolVar(&configuration.LocalOnly, "local-only", defaultConfiguration.LocalOnly, "disable remote LLM fallback")
	flag.String("companion-url", "", "ignored; device units written before 2026-10-01 still pass it, and an undefined flag stops the daemon")
	flag.Bool("prefer-companion-llm", false, "ignored; device units written in May 2026 still pass it, and an undefined flag stops the daemon")
	shouldPrintCapabilities := flag.Bool("print-capabilities", false, "print the capabilities block the agent's runtime document needs, and exit")
	modelLadderKeyPath := flag.String("print-model-ladder", "", "print the languageModel block the agent's runtime document needs, with this path named as each endpoint's key file, and exit")
	modelLadderEndpoint := flag.String("model-endpoint", "", "the OpenAI-compatible endpoint the printed ladder reaches, when this company runs its models somewhere of its own")
	modelLadderGateway := flag.String("model-gateway", "", "the company's central plane; with one, the printed ladder reaches the --model-route, which follows whoever pays")
	modelLadderRoute := flag.String("model-route", "", "the URL of the model route capabilityd answers on, which the printed ladder reaches when it names a central plane")
	modelLadderRouteKeyPath := flag.String("model-route-key", "", "the file holding the service token, named as each endpoint's key file when the ladder reaches the model route")
	flag.String("model-gateway-key", "", "ignored; the model route asks the plane who pays, and a preparation written before it still passes this")
	flag.Parse()
	if *shouldPrintCapabilities {
		printCapabilities(configuration.SocketPath)
		return
	}
	if strings.TrimSpace(*modelLadderKeyPath) != "" {
		document, errorValue := modelladder.CompanyLanguageModelDocument(*modelLadderGateway, *modelLadderRoute, *modelLadderRouteKeyPath, *modelLadderEndpoint, *modelLadderKeyPath)
		if errorValue != nil {
			fmt.Fprintln(os.Stderr, errorValue.Error())
			os.Exit(1)
		}
		printJSONDocument(document)
		return
	}
	if strings.TrimSpace(configuration.ChatdPlatform) == "" {
		fmt.Fprintln(os.Stderr, "--chatd-platform names the messenger this company runs, and every message tool reaches it through chatd; capabilityd delivers nothing without it")
		os.Exit(1)
	}

	if errorValue := capabilityd.Run(configuration); errorValue != nil {
		fmt.Fprintln(os.Stderr, errorValue.Error())
		os.Exit(1)
	}
}

func printCapabilities(socketPath string) {
	printJSONDocument(map[string]any{
		"transport":      "unix",
		"unixSocketPath": socketPath,
		"endpoint":       "http://internkim-capability",
		"timeoutSecond":  30,
	})
}

func printJSONDocument(document any) {
	encoder := json.NewEncoder(os.Stdout)
	encoder.SetIndent("", "  ")
	if errorValue := encoder.Encode(document); errorValue != nil {
		fmt.Fprintln(os.Stderr, errorValue.Error())
		os.Exit(1)
	}
}
