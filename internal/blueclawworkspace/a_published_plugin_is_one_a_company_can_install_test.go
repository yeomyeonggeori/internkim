package blueclawworkspace

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

const publishedPluginsPath = "../../plugins"

const internkimExtensionNamespace = "kim.intern"

type agentPluginsVersion struct {
	mcpSchemaURL       string
	remoteServerFields []string
}

var publishedPluginVersions = map[string]agentPluginsVersion{
	PluginSchemaURL: {
		mcpSchemaURL:       "https://agent-plugins.org/schemas/1.0.0/mcp.schema.json",
		remoteServerFields: []string{"type", "url", "headers"},
	},
	PluginSchemaWithServerExtensionsURL: {
		mcpSchemaURL:       "https://agent-plugins.org/schemas/1.1.0/mcp.schema.json",
		remoteServerFields: []string{"type", "url", "headers", "extensions"},
	},
}

type publishedMCPConfiguration struct {
	Schema  string                                `json:"$schema"`
	Servers map[string]map[string]json.RawMessage `json:"mcpServers"`
}

type internkimServerExtension struct {
	OAuth struct {
		Scopes                  []string          `json:"scopes"`
		AuthorizationParameters map[string]string `json:"authorizationParameters"`
	} `json:"oauth"`
}

func TestEveryPluginThisRepositoryPublishesIsOneACompanyCanInstall(t *testing.T) {
	pluginPaths := publishedPluginPaths(t)
	if len(pluginPaths) == 0 {
		t.Fatalf("no plugin is published under %s", publishedPluginsPath)
	}
	for _, pluginPath := range pluginPaths {
		manifest, errorValue := ReadPluginManifest(pluginPath)
		if errorValue != nil {
			t.Fatal(errorValue)
		}
		if manifest.Name != filepath.Base(pluginPath) {
			t.Fatalf("%s names itself %q; a published plugin's directory carries its name", pluginPath, manifest.Name)
		}
		requireRemoteServersNamingTheirScopes(t, pluginPath, publishedPluginVersions[manifest.Schema])
		requirePublishedSkillsWithinPromptBudget(t, pluginPath)
	}
}

func publishedPluginPaths(t *testing.T) []string {
	t.Helper()
	manifestPaths, errorValue := filepath.Glob(filepath.Join(publishedPluginsPath, "*", "plugin.json"))
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	pluginPaths := []string{}
	for _, manifestPath := range manifestPaths {
		pluginPaths = append(pluginPaths, filepath.Dir(manifestPath))
	}
	return pluginPaths
}

func requireRemoteServersNamingTheirScopes(t *testing.T, pluginPath string, version agentPluginsVersion) {
	t.Helper()
	configurationPath := filepath.Join(pluginPath, "mcp.json")
	configuration := readPublishedMCPConfiguration(t, configurationPath)
	if configuration.Schema != version.mcpSchemaURL {
		t.Fatalf("%s targets %q; the spec requires the version plugin.json targets, %q", configurationPath, configuration.Schema, version.mcpSchemaURL)
	}
	if len(configuration.Servers) == 0 {
		t.Fatalf("%s names no server", configurationPath)
	}
	for serverName, server := range configuration.Servers {
		requireRemoteServer(t, configurationPath, serverName, server, version)
		extension := readInternkimServerExtension(t, configurationPath, serverName, server)
		if len(extension.OAuth.Scopes) == 0 {
			t.Fatalf("%s: server %s names no scope under extensions[%q].oauth.scopes; a server's metadata may offer far more than the plugin needs", configurationPath, serverName, internkimExtensionNamespace)
		}
	}
}

func readPublishedMCPConfiguration(t *testing.T, configurationPath string) publishedMCPConfiguration {
	t.Helper()
	document, errorValue := os.ReadFile(configurationPath)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	configuration := publishedMCPConfiguration{}
	if errorValue := json.Unmarshal(document, &configuration); errorValue != nil {
		t.Fatalf("%s: %v", configurationPath, errorValue)
	}
	return configuration
}

func requireRemoteServer(t *testing.T, configurationPath string, serverName string, server map[string]json.RawMessage, version agentPluginsVersion) {
	t.Helper()
	for field := range server {
		if !slices.Contains(version.remoteServerFields, field) {
			t.Fatalf("%s: server %s carries %q, and an unknown field makes the entry invalid to every conforming client", configurationPath, serverName, field)
		}
	}
	transport, address := "", ""
	_ = json.Unmarshal(server["type"], &transport)
	_ = json.Unmarshal(server["url"], &address)
	if transport != "streamable-http" || !strings.HasPrefix(address, "https://") {
		t.Fatalf("%s: server %s is %q at %q; a company installs only streamable-http servers reached over HTTPS", configurationPath, serverName, transport, address)
	}
}

func readInternkimServerExtension(t *testing.T, configurationPath string, serverName string, server map[string]json.RawMessage) internkimServerExtension {
	t.Helper()
	namespaces := map[string]json.RawMessage{}
	if extensions, isPresent := server["extensions"]; isPresent {
		if errorValue := json.Unmarshal(extensions, &namespaces); errorValue != nil {
			t.Fatalf("%s: server %s: extensions: %v", configurationPath, serverName, errorValue)
		}
	}
	extension := internkimServerExtension{}
	document, isPresent := namespaces[internkimExtensionNamespace]
	if !isPresent {
		return extension
	}
	decoder := json.NewDecoder(bytes.NewReader(document))
	decoder.DisallowUnknownFields()
	if errorValue := decoder.Decode(&extension); errorValue != nil {
		t.Fatalf("%s: server %s: extensions[%q]: %v", configurationPath, serverName, internkimExtensionNamespace, errorValue)
	}
	return extension
}

func requirePublishedSkillsWithinPromptBudget(t *testing.T, pluginPath string) {
	t.Helper()
	skillDocumentPaths, errorValue := filepath.Glob(filepath.Join(pluginPath, "skills", "*", "SKILL.md"))
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	if len(skillDocumentPaths) == 0 {
		t.Fatalf("%s has no skill", pluginPath)
	}
	for _, skillDocumentPath := range skillDocumentPaths {
		requireSkillDocumentWithinPromptBudget(t, skillDocumentPath)
	}
}
