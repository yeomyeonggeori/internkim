package externalplugin

import (
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

var publishedPluginsPath = filepath.Join("..", "..", ".dependency", "internkim-plugin", DirectoryPluginsPath)

func TestEveryPluginTheDefaultDirectoryPublishesIsOneACompanyCanInstall(t *testing.T) {
	manifestPaths, errorValue := filepath.Glob(filepath.Join(publishedPluginsPath, "*", PluginManifestFileName))
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	if len(manifestPaths) == 0 {
		t.Fatalf("no plugin is published under %s", publishedPluginsPath)
	}
	for _, manifestPath := range manifestPaths {
		pluginPath := filepath.Dir(manifestPath)
		plugin, errorValue := ReadPlugin(pluginPath)
		if errorValue != nil {
			t.Fatal(errorValue)
		}
		requirePublishedPlugin(t, pluginPath, plugin)
		requireSkillsNameOnlyTheirOwnServersTools(t, pluginPath, plugin)
	}
}

func TestEveryPublishedPluginIsListedInTheDefaultDirectoryAsTheRepositoryItNames(t *testing.T) {
	directory, errorValue := ReadDirectory(publishedPluginsPath)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	if len(directory.Unreadable) > 0 {
		t.Fatalf("the directory leaves out %v", directory.Unreadable)
	}
	for _, entry := range directory.Entries {
		if entry.DisplayName == "" {
			t.Fatalf("%s has no displayName, the name an administrator says", entry.Path)
		}
		if repository := publishedRepositoryOf(t, entry.Name); repository != DefaultDirectoryRepository {
			t.Fatalf("%s names its repository %q, and the default directory it is listed in is %s", entry.Path, repository, DefaultDirectoryRepository)
		}
	}
}

func publishedRepositoryOf(t *testing.T, name string) string {
	t.Helper()
	document, errorValue := os.ReadFile(filepath.Join(publishedPluginsPath, name, PluginManifestFileName))
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	var manifest struct {
		Repository string `json:"repository"`
	}
	if errorValue := json.Unmarshal(document, &manifest); errorValue != nil {
		t.Fatal(errorValue)
	}
	return manifest.Repository
}

func requireSkillsNameOnlyTheirOwnServersTools(t *testing.T, pluginPath string, plugin Plugin) {
	t.Helper()
	skills, errorValue := ReadSkills(pluginPath)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	for _, skill := range skills {
		for _, reference := range skill.ToolReferences {
			if strings.Contains(reference, ToolNameSeparator) && !slices.Contains(plugin.NamedTools, reference) {
				t.Fatalf("%s: skill %s names %s, which no server of the plugin would list, so installing it accepts nothing for it", pluginPath, skill.Name, reference)
			}
		}
	}
}

func requirePublishedPlugin(t *testing.T, pluginPath string, plugin Plugin) {
	t.Helper()
	if plugin.Name != filepath.Base(pluginPath) {
		t.Fatalf("%s names itself %q; a published plugin's directory carries its name", pluginPath, plugin.Name)
	}
	if len(plugin.Skills) == 0 {
		t.Fatalf("%s has no skill", pluginPath)
	}
	for _, server := range plugin.Servers {
		if len(server.OAuth.Scopes) == 0 {
			t.Fatalf("%s: server %s names no scope under extensions[%q].oauth.scopes; a server's metadata may offer far more than the plugin needs", pluginPath, server.Name, ExtensionNamespace)
		}
		if !strings.HasPrefix(server.URL, "https://") {
			t.Fatalf("%s: server %s is at %s", pluginPath, server.Name, server.URL)
		}
	}
}
