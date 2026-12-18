package externalplugin

import (
	"context"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/externalplugin/externalplugintest"
)

func keptFiles(t *testing.T, directory string) []string {
	t.Helper()
	files := []string{}
	filepath.WalkDir(directory, func(path string, entry os.DirEntry, errorValue error) error {
		if errorValue == nil && !entry.IsDir() {
			relative, _ := filepath.Rel(directory, path)
			files = append(files, filepath.ToSlash(relative))
		}
		return nil
	})
	slices.Sort(files)
	return files
}

func TestFetchingAPluginKeepsOnlyItsManifestServersAndSkillFiles(t *testing.T) {
	repository := externalplugintest.ServeRepositoryWithLinks(t, map[string]string{
		"README.md":                  "a marketplace",
		"kit/plugin.json":            pluginManifestDocument,
		"kit/mcp.json":               serverConfigurationDocument(""),
		"kit/hooks/hooks.json":       "{}",
		"kit/install.sh":             "touch /tmp/ran",
		"kit/skills/setup/SKILL.md":  "---\nname: setup\n---\n",
		"kit/skills/setup/notes.txt": "notes",
	}, map[string]string{"kit/skills/linked": "/etc/hosts"})
	fetcher := Fetcher{Environment: repository.FetchEnvironment()}
	checkout, errorValue := fetcher.Fetch(context.Background(), Source{Repository: repository.Address, Commit: repository.Commit, Path: "kit"})
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	defer checkout.Remove()
	expected := []string{"mcp.json", "plugin.json", "skills/setup/SKILL.md", "skills/setup/notes.txt"}
	if files := keptFiles(t, checkout.Directory); !slices.Equal(files, expected) {
		t.Fatalf("kept %v, want %v", files, expected)
	}
	if _, errorValue := ReadPlugin(checkout.Directory); errorValue != nil {
		t.Fatal(errorValue)
	}
}

func TestAPluginFileOverItsCapRefusesTheFetchNamingIt(t *testing.T) {
	repository := externalplugintest.ServeRepository(t, map[string]string{
		"kit/plugin.json":           pluginManifestDocument,
		"kit/skills/huge/SKILL.md":  "---\nname: huge\n---\n",
		"kit/skills/huge/model.bin": strings.Repeat("x", maximumSkillFileBytes+1),
	})
	fetcher := Fetcher{Environment: repository.FetchEnvironment()}
	_, errorValue := fetcher.Fetch(context.Background(), Source{Repository: repository.Address, Commit: repository.Commit, Path: "kit"})
	if errorValue == nil || !strings.Contains(errorValue.Error(), "skills/huge/model.bin") {
		t.Fatalf("error = %v", errorValue)
	}
}

func TestASourceIsAnHTTPSRepositoryAtAFullCommit(t *testing.T) {
	commit := strings.Repeat("a", 40)
	for _, source := range []Source{
		{Repository: "file:///srv/plugins", Commit: commit},
		{Repository: "https://git.example.com/plugins", Commit: "main"},
		{Repository: "https://git.example.com/plugins", Commit: commit, Path: "../elsewhere"},
		{Repository: "https://git.example.com/plugins", Commit: commit, Path: "kit/"},
	} {
		if errorValue := source.Validate(); errorValue == nil {
			t.Fatalf("%+v was accepted", source)
		}
	}
}

func TestABranchOrTagResolvesToTheCommitItNamesNow(t *testing.T) {
	repository := externalplugintest.ServeRepository(t, map[string]string{"kit/plugin.json": pluginManifestDocument})
	releaseCommit := repository.CommitOnBranch(t, "release")
	repository.Tag(t, "v1.0.0", releaseCommit)
	fetcher := Fetcher{Environment: repository.FetchEnvironment()}
	for reference, expected := range map[string]string{
		"release":              releaseCommit,
		"v1.0.0":               releaseCommit,
		DefaultBranchReference: repository.Commit,
	} {
		commit, errorValue := fetcher.ResolveCommit(context.Background(), repository.Address, reference)
		if errorValue != nil || commit != expected {
			t.Fatalf("%s resolved to %q, %v; want %s", reference, commit, errorValue, expected)
		}
	}
}

func TestAReferenceTheRepositoryLacksIsRefusedNamingIt(t *testing.T) {
	repository := externalplugintest.ServeRepository(t, map[string]string{"kit/plugin.json": pluginManifestDocument})
	fetcher := Fetcher{Environment: repository.FetchEnvironment()}
	for _, reference := range []string{"no-such-branch", "--upload-pack=touch"} {
		_, errorValue := fetcher.ResolveCommit(context.Background(), repository.Address, reference)
		if errorValue == nil || !strings.Contains(errorValue.Error(), reference) {
			t.Fatalf("%s: error = %v", reference, errorValue)
		}
	}
}
