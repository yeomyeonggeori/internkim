package blueclawworkspace

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"slices"
)

// Each is a const in its version of the Agent Plugins specification, so a
// manifest naming any other value is rejected by every conforming client.
const (
	PluginSchemaURL                     = "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json"
	PluginSchemaWithServerExtensionsURL = "https://agent-plugins.org/schemas/1.1.0/plugin.schema.json"
)

var recognizedPluginSchemaURLs = []string{PluginSchemaURL, PluginSchemaWithServerExtensionsURL}

type PluginManifest struct {
	Schema      string                     `json:"$schema"`
	Name        string                     `json:"name"`
	DisplayName string                     `json:"displayName"`
	Description string                     `json:"description"`
	Version     string                     `json:"version"`
	Extensions  map[string]json.RawMessage `json:"extensions"`
	Path        string                     `json:"-"`
}

func ReadPluginManifest(pluginPath string) (PluginManifest, error) {
	manifestPath := filepath.Join(pluginPath, "plugin.json")
	document, errorValue := os.ReadFile(manifestPath)
	if errorValue != nil {
		return PluginManifest{}, errorValue
	}
	manifest := PluginManifest{Path: pluginPath}
	if errorValue := json.Unmarshal(document, &manifest); errorValue != nil {
		return PluginManifest{}, fmt.Errorf("%s: %w", manifestPath, errorValue)
	}
	if !slices.Contains(recognizedPluginSchemaURLs, manifest.Schema) {
		return PluginManifest{}, fmt.Errorf("%s names schema %q, and this reader recognizes only %q", manifestPath, manifest.Schema, recognizedPluginSchemaURLs)
	}
	if manifest.Name == "" || manifest.Version == "" {
		return PluginManifest{}, fmt.Errorf("%s must name the plugin and its version", manifestPath)
	}
	return manifest, nil
}

func PluginManifests(scriptDir string) ([]PluginManifest, error) {
	manifests := []PluginManifest{}
	for _, pluginPath := range PluginPaths(scriptDir) {
		manifest, errorValue := ReadPluginManifest(pluginPath)
		if errorValue != nil {
			return nil, errorValue
		}
		manifests = append(manifests, manifest)
	}
	return manifests, nil
}
