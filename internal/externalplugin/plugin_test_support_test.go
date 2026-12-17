package externalplugin

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/blueclawworkspace"
)

const pluginManifestDocument = `{"$schema":"` + blueclawworkspace.PluginSchemaWithServerExtensionsURL + `","name":"scripted","version":"1.0.0"}`

func pluginDirectory(t *testing.T, files map[string]string) string {
	t.Helper()
	directory := t.TempDir()
	for name, content := range files {
		target := filepath.Join(directory, filepath.FromSlash(name))
		if errorValue := os.MkdirAll(filepath.Dir(target), 0o755); errorValue != nil {
			t.Fatal(errorValue)
		}
		if errorValue := os.WriteFile(target, []byte(content), 0o644); errorValue != nil {
			t.Fatal(errorValue)
		}
	}
	return directory
}

func serverConfigurationDocument(servers string) string {
	return `{"$schema":"https://agent-plugins.org/schemas/1.1.0/mcp.schema.json","mcpServers":{` + servers + `}}`
}
