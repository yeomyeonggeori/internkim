package externalplugin

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
)

const (
	checkoutSourceFileName = ".source.json"
	stagingDirectoryPrefix = ".staging-"
	readableDirectoryMode  = 0o755
	readableFileMode       = 0o644
)

type InstalledPlugin struct {
	Name   string
	Source Source
}

type Share struct {
	Root    string
	Fetcher interface {
		Fetch(ctx context.Context, source Source) (Checkout, error)
	}
}

func (share Share) Keep(ctx context.Context, installed []InstalledPlugin) error {
	if errorValue := os.MkdirAll(share.Root, readableDirectoryMode); errorValue != nil {
		return errorValue
	}
	failures := []error{}
	for _, plugin := range installed {
		if errorValue := share.place(ctx, plugin); errorValue != nil {
			failures = append(failures, fmt.Errorf("plugin %s: %w", plugin.Name, errorValue))
		}
	}
	failures = append(failures, share.removeAllBut(installed))
	return errors.Join(failures...)
}

func (share Share) place(ctx context.Context, plugin InstalledPlugin) error {
	if errorValue := CheckPluginName(plugin.Name); errorValue != nil {
		return errorValue
	}
	target := filepath.Join(share.Root, plugin.Name)
	if placedSource, isPlaced := sourceAt(target); isPlaced && placedSource == plugin.Source {
		return nil
	}
	checkout, errorValue := share.Fetcher.Fetch(ctx, plugin.Source)
	if errorValue != nil {
		return errorValue
	}
	defer checkout.Remove()
	fetched, errorValue := ReadPlugin(checkout.Directory)
	if errorValue != nil {
		return errorValue
	}
	if fetched.Name != plugin.Name {
		return fmt.Errorf("%s at %s is called %s, not %s", plugin.Source.Repository, plugin.Source.Commit, fetched.Name, plugin.Name)
	}
	return share.replace(target, checkout.Directory, plugin.Source)
}

func (share Share) replace(target string, checkoutDirectory string, source Source) error {
	staging, errorValue := os.MkdirTemp(share.Root, stagingDirectoryPrefix)
	if errorValue != nil {
		return errorValue
	}
	defer os.RemoveAll(staging)
	placed := filepath.Join(staging, "placed")
	if errorValue := os.CopyFS(placed, os.DirFS(checkoutDirectory)); errorValue != nil {
		return errorValue
	}
	if errorValue := writeSource(placed, source); errorValue != nil {
		return errorValue
	}
	if errorValue := makeWorldReadable(placed); errorValue != nil {
		return errorValue
	}
	if errorValue := os.Rename(target, filepath.Join(staging, "replaced")); errorValue != nil && !errors.Is(errorValue, fs.ErrNotExist) {
		return errorValue
	}
	return os.Rename(placed, target)
}

func (share Share) removeAllBut(installed []InstalledPlugin) error {
	entries, errorValue := os.ReadDir(share.Root)
	if errorValue != nil {
		return errorValue
	}
	isInstalled := map[string]bool{}
	for _, plugin := range installed {
		isInstalled[plugin.Name] = true
	}
	failures := []error{}
	for _, entry := range entries {
		if isInstalled[entry.Name()] || !share.madeEntry(entry.Name()) {
			continue
		}
		failures = append(failures, os.RemoveAll(filepath.Join(share.Root, entry.Name())))
	}
	return errors.Join(failures...)
}

func (share Share) madeEntry(name string) bool {
	if strings.HasPrefix(name, stagingDirectoryPrefix) {
		return true
	}
	_, isPlaced := sourceAt(filepath.Join(share.Root, name))
	return isPlaced
}

func sourceAt(directory string) (Source, bool) {
	content, errorValue := os.ReadFile(filepath.Join(directory, checkoutSourceFileName))
	if errorValue != nil {
		return Source{}, false
	}
	var source Source
	if json.Unmarshal(content, &source) != nil {
		return Source{}, false
	}
	return source, true
}

func writeSource(directory string, source Source) error {
	content, errorValue := json.Marshal(source)
	if errorValue != nil {
		return errorValue
	}
	return os.WriteFile(filepath.Join(directory, checkoutSourceFileName), content, readableFileMode)
}

func makeWorldReadable(root string) error {
	return filepath.WalkDir(root, func(path string, entry fs.DirEntry, errorValue error) error {
		if errorValue != nil {
			return errorValue
		}
		if entry.IsDir() {
			return os.Chmod(path, readableDirectoryMode)
		}
		return os.Chmod(path, readableFileMode)
	})
}
