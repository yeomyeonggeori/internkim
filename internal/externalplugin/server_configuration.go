package externalplugin

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"slices"

	"github.com/yeomyeonggeori/internkim/internal/blueclawworkspace"
)

const (
	ServerConfigurationFileName = "mcp.json"
	ExtensionNamespace          = "kim.intern"
	streamableHTTPTransport     = "streamable-http"
)

var serverConfigurationSchemaFor = map[string]string{
	blueclawworkspace.PluginSchemaURL:                     "https://agent-plugins.org/schemas/1.0.0/mcp.schema.json",
	blueclawworkspace.PluginSchemaWithServerExtensionsURL: "https://agent-plugins.org/schemas/1.1.0/mcp.schema.json",
}

var serverNamePattern = regexp.MustCompile(`^[A-Za-z0-9-]+(_[A-Za-z0-9-]+)*$`)

type Server struct {
	Name  string
	URL   string
	OAuth ServerOAuth
}

type ServerOAuth struct {
	Scopes                  []string          `json:"scopes"`
	AuthorizationParameters map[string]string `json:"authorizationParameters"`
}

type serverConfiguration struct {
	Schema  string                     `json:"$schema"`
	Servers map[string]json.RawMessage `json:"mcpServers"`
}

type remoteServerEntry struct {
	Type       string                     `json:"type"`
	URL        string                     `json:"url"`
	Headers    map[string]string          `json:"headers"`
	Extensions map[string]json.RawMessage `json:"extensions"`
}

type serverExtension struct {
	OAuth ServerOAuth `json:"oauth"`
}

func ReadServers(pluginPath string, pluginSchema string) ([]Server, error) {
	configurationPath := filepath.Join(pluginPath, ServerConfigurationFileName)
	document, errorValue := os.ReadFile(configurationPath)
	if os.IsNotExist(errorValue) {
		return []Server{}, nil
	}
	if errorValue != nil {
		return nil, errorValue
	}
	servers, errorValue := serversOf(document, pluginSchema)
	if errorValue != nil {
		return nil, fmt.Errorf("%s: %w", configurationPath, errorValue)
	}
	return servers, nil
}

func serversOf(document []byte, pluginSchema string) ([]Server, error) {
	var configuration serverConfiguration
	if errorValue := decodeStrictly(document, &configuration); errorValue != nil {
		return nil, errorValue
	}
	if expected := serverConfigurationSchemaFor[pluginSchema]; configuration.Schema != expected {
		return nil, fmt.Errorf("names schema %q, and a plugin whose plugin.json names %q takes %q", configuration.Schema, pluginSchema, expected)
	}
	names := make([]string, 0, len(configuration.Servers))
	for name := range configuration.Servers {
		names = append(names, name)
	}
	slices.Sort(names)
	servers := make([]Server, 0, len(names))
	for _, name := range names {
		server, errorValue := serverOf(name, configuration.Servers[name], pluginSchema)
		if errorValue != nil {
			return nil, fmt.Errorf("server %s: %w", name, errorValue)
		}
		servers = append(servers, server)
	}
	return servers, nil
}

func serverOf(name string, document json.RawMessage, pluginSchema string) (Server, error) {
	if !serverNamePattern.MatchString(name) {
		return Server{}, fmt.Errorf("a server's name prefixes its tools as <server>__<tool>, so it is letters, digits, - and single _ only")
	}
	var transport struct {
		Type string `json:"type"`
	}
	if errorValue := json.Unmarshal(document, &transport); errorValue != nil {
		return Server{}, errorValue
	}
	if transport.Type != streamableHTTPTransport {
		return Server{}, fmt.Errorf("is a %q server, and a company installs only %s servers: anything else would run or reach another publisher's code on the company's computer", transport.Type, streamableHTTPTransport)
	}
	var entry remoteServerEntry
	if errorValue := decodeStrictly(document, &entry); errorValue != nil {
		return Server{}, errorValue
	}
	return remoteServerOf(name, entry, pluginSchema)
}

func remoteServerOf(name string, entry remoteServerEntry, pluginSchema string) (Server, error) {
	if len(entry.Headers) > 0 {
		return Server{}, fmt.Errorf("names headers, and the company's computer sends a server only the requester's own grant")
	}
	if len(entry.Extensions) > 0 && pluginSchema == blueclawworkspace.PluginSchemaURL {
		return Server{}, fmt.Errorf("carries extensions, which %s does not define; target %s", pluginSchema, blueclawworkspace.PluginSchemaWithServerExtensionsURL)
	}
	if !isSecureAddress(entry.URL) {
		return Server{}, fmt.Errorf("is at %q, and a server is reached only over https", entry.URL)
	}
	extension, errorValue := extensionOf(entry.Extensions)
	if errorValue != nil {
		return Server{}, errorValue
	}
	return Server{Name: name, URL: entry.URL, OAuth: extension.OAuth}, nil
}

func extensionOf(extensions map[string]json.RawMessage) (serverExtension, error) {
	var extension serverExtension
	document, isPresent := extensions[ExtensionNamespace]
	if !isPresent {
		return extension, nil
	}
	if errorValue := decodeStrictly(document, &extension); errorValue != nil {
		return serverExtension{}, fmt.Errorf("extensions[%q]: %w", ExtensionNamespace, errorValue)
	}
	return extension, nil
}

func isSecureAddress(address string) bool {
	parsed, errorValue := url.Parse(address)
	return errorValue == nil && parsed.Scheme == "https" && parsed.Host != "" && parsed.User == nil
}

func decodeStrictly(document []byte, target any) error {
	decoder := json.NewDecoder(bytes.NewReader(document))
	decoder.DisallowUnknownFields()
	if errorValue := decoder.Decode(target); errorValue != nil {
		return errorValue
	}
	if decoder.More() {
		return fmt.Errorf("carries more than one JSON value")
	}
	return nil
}
