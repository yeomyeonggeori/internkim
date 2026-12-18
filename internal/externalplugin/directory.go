package externalplugin

import (
	"context"
	"fmt"
	"path"
	"path/filepath"
	"slices"
	"strings"

	"github.com/yeomyeonggeori/internkim/internal/blueclawworkspace"
)

const (
	DefaultDirectoryRepository = "https://github.com/yeomyeonggeori/internkim-plugin"
	DirectoryPluginsPath       = "plugins"
	MaximumDirectoryPlugins    = 100
)

type DirectoryEntry struct {
	Name        string
	DisplayName string
	Description string
	Version     string
	Path        string
}

type Directory struct {
	Entries    []DirectoryEntry
	Unreadable []string
}

func (fetcher Fetcher) ListDirectory(ctx context.Context, repository string, commit string) (Directory, error) {
	source := Source{Repository: repository, Commit: commit, Path: DirectoryPluginsPath}
	if errorValue := source.Validate(); errorValue != nil {
		return Directory{}, errorValue
	}
	checkout, errorValue := fetcher.read(ctx, treeRead{source: source, files: []keptFile{{pattern: "*/" + PluginManifestFileName, limit: maximumManifestBytes}}})
	if errorValue != nil {
		return Directory{}, errorValue
	}
	defer checkout.Remove()
	return ReadDirectory(checkout.Directory)
}

func ReadDirectory(pluginsPath string) (Directory, error) {
	manifestPaths, errorValue := filepath.Glob(filepath.Join(pluginsPath, "*", PluginManifestFileName))
	if errorValue != nil {
		return Directory{}, errorValue
	}
	if len(manifestPaths) > MaximumDirectoryPlugins {
		return Directory{}, fmt.Errorf("the directory holds %d plugins, more than the %d one may list", len(manifestPaths), MaximumDirectoryPlugins)
	}
	directory := Directory{Entries: []DirectoryEntry{}, Unreadable: []string{}}
	for _, manifestPath := range manifestPaths {
		entry, errorValue := directoryEntryAt(filepath.Dir(manifestPath))
		if errorValue != nil {
			directory.Unreadable = append(directory.Unreadable, errorValue.Error())
			continue
		}
		directory.Entries = append(directory.Entries, entry)
	}
	slices.SortFunc(directory.Entries, func(first DirectoryEntry, second DirectoryEntry) int {
		return strings.Compare(first.Name, second.Name)
	})
	return directory, nil
}

func directoryEntryAt(pluginPath string) (DirectoryEntry, error) {
	directoryName := filepath.Base(pluginPath)
	manifest, errorValue := blueclawworkspace.ReadPluginManifest(pluginPath)
	if errorValue != nil {
		return DirectoryEntry{}, fmt.Errorf("%s: %w", directoryName, errorValue)
	}
	if manifest.Name != directoryName {
		return DirectoryEntry{}, fmt.Errorf("%s: its plugin.json names it %q, and a listed plugin's directory carries its name", directoryName, manifest.Name)
	}
	return DirectoryEntry{
		Name:        manifest.Name,
		DisplayName: manifest.DisplayName,
		Description: manifest.Description,
		Version:     manifest.Version,
		Path:        path.Join(DirectoryPluginsPath, directoryName),
	}, nil
}
