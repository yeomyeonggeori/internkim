package externalplugin

import (
	"context"
	"reflect"
	"strings"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/blueclawworkspace"
	"github.com/yeomyeonggeori/internkim/internal/externalplugin/externalplugintest"
)

func manifestOf(name string, extra string) string {
	return `{"$schema":"` + blueclawworkspace.PluginSchemaWithServerExtensionsURL + `","name":"` + name + `","version":"1.0.0"` + extra + `}`
}

func TestTheDirectoryListsEachPluginFromItsOwnManifestAtOneCommit(t *testing.T) {
	repository := externalplugintest.ServeRepository(t, map[string]string{
		"README.md":                           "a directory",
		"kit/plugin.json":                     pluginManifestDocument,
		"kit/skills/setup/SKILL.md":           "---\nname: setup\n---\n",
		"plugins/sample-calendar/plugin.json": manifestOf("sample-calendar", `,"displayName":"Sample Calendar","description":"Book meetings on a sample calendar."`),
		"plugins/sample-calendar/mcp.json":    serverConfigurationDocument(""),
		"plugins/sample-notes/plugin.json":    manifestOf("sample-notes", ""),
		"plugins/notes-draft/README.md":       "no manifest here",
		"plugins/README.md":                   "the plugins",
	})
	fetcher := Fetcher{Environment: repository.FetchEnvironment()}
	directory, errorValue := fetcher.ListDirectory(context.Background(), repository.Address, repository.Commit)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	expected := []DirectoryEntry{
		{Name: "sample-calendar", DisplayName: "Sample Calendar", Description: "Book meetings on a sample calendar.", Version: "1.0.0", Path: "plugins/sample-calendar"},
		{Name: "sample-notes", Version: "1.0.0", Path: "plugins/sample-notes"},
	}
	if !reflect.DeepEqual(directory.Entries, expected) || len(directory.Unreadable) != 0 {
		t.Fatalf("directory = %+v", directory)
	}
}

func TestADirectoryEntryThatNamesItselfSomethingElseIsLeftOut(t *testing.T) {
	pluginsPath := pluginDirectory(t, map[string]string{
		"sample-ledger/plugin.json": manifestOf("sample-books", ""),
		"sample-notes/plugin.json":  manifestOf("sample-notes", ""),
		"sample-broken/plugin.json": "{",
	})
	directory, errorValue := ReadDirectory(pluginsPath)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	if len(directory.Entries) != 1 || directory.Entries[0].Name != "sample-notes" {
		t.Fatalf("entries = %+v", directory.Entries)
	}
	if unreadable := strings.Join(directory.Unreadable, "\n"); !strings.Contains(unreadable, "sample-ledger") || !strings.Contains(unreadable, "sample-broken") {
		t.Fatalf("unreadable = %v", directory.Unreadable)
	}
}
