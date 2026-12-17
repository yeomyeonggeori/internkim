package externalplugin

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

var (
	firstCommit  = strings.Repeat("a", 40)
	secondCommit = strings.Repeat("b", 40)
)

type scriptedFetcher struct {
	filesByCommit map[string]map[string]string
	fetched       []Source
	t             *testing.T
}

func (fetcher *scriptedFetcher) Fetch(_ context.Context, source Source) (Checkout, error) {
	fetcher.fetched = append(fetcher.fetched, source)
	return Checkout{Directory: pluginDirectory(fetcher.t, fetcher.filesByCommit[source.Commit])}, nil
}

func scriptedPluginFiles(skillName string) map[string]string {
	return map[string]string{
		PluginManifestFileName:                    pluginManifestDocument,
		"skills/" + skillName + "/SKILL.md":       "---\nname: " + skillName + "\n---\n",
		"skills/" + skillName + "/scripts/run.sh": "echo run\n",
	}
}

func newScriptedShare(t *testing.T) (Share, *scriptedFetcher) {
	fetcher := &scriptedFetcher{t: t, filesByCommit: map[string]map[string]string{
		firstCommit:  scriptedPluginFiles("setup"),
		secondCommit: scriptedPluginFiles("meeting"),
	}}
	return Share{Root: filepath.Join(t.TempDir(), "plugins"), Fetcher: fetcher}, fetcher
}

func installedAt(commit string) InstalledPlugin {
	return InstalledPlugin{Name: "scripted", Source: Source{Repository: "https://git.example.com/plugins", Commit: commit, Path: "kit"}}
}

func keep(t *testing.T, share Share, installed ...InstalledPlugin) {
	t.Helper()
	if errorValue := share.Keep(context.Background(), installed); errorValue != nil {
		t.Fatal(errorValue)
	}
}

func TestTheSharePutsEachInstalledSkillWhereBlueclawReadsItReadableByEveryone(t *testing.T) {
	share, _ := newScriptedShare(t)
	keep(t, share, installedAt(firstCommit))

	for path, expectedMode := range map[string]os.FileMode{
		"scripted":                             readableDirectoryMode,
		"scripted/skills/setup":                readableDirectoryMode,
		"scripted/skills/setup/SKILL.md":       readableFileMode,
		"scripted/skills/setup/scripts/run.sh": readableFileMode,
		"scripted/" + PluginManifestFileName:   readableFileMode,
	} {
		information, errorValue := os.Stat(filepath.Join(share.Root, path))
		if errorValue != nil {
			t.Fatal(errorValue)
		}
		if information.Mode().Perm() != expectedMode {
			t.Fatalf("%s is %v, want %v", path, information.Mode().Perm(), expectedMode)
		}
	}
}

func TestTheShareFetchesAPluginAgainOnlyWhenItsRecordedCommitMoves(t *testing.T) {
	share, fetcher := newScriptedShare(t)
	keep(t, share, installedAt(firstCommit))
	keep(t, share, installedAt(firstCommit))
	if len(fetcher.fetched) != 1 {
		t.Fatalf("an unchanged plugin was fetched %d times", len(fetcher.fetched))
	}

	keep(t, share, installedAt(secondCommit))
	if _, errorValue := os.Stat(filepath.Join(share.Root, "scripted/skills/meeting/SKILL.md")); errorValue != nil {
		t.Fatalf("the new commit's skill is missing: %v", errorValue)
	}
	if _, errorValue := os.Stat(filepath.Join(share.Root, "scripted/skills/setup")); !os.IsNotExist(errorValue) {
		t.Fatalf("the old commit's skill is still there: %v", errorValue)
	}
	if entries, _ := os.ReadDir(share.Root); len(entries) != 1 {
		t.Fatalf("the share holds %d entries after a replacement, want the plugin alone", len(entries))
	}
}

func TestTheShareRemovesWhatItPlacedOnceTheRecordNoLongerNamesIt(t *testing.T) {
	share, _ := newScriptedShare(t)
	keep(t, share, installedAt(firstCommit))
	somebodyElses := filepath.Join(share.Root, "hand-made")
	if errorValue := os.MkdirAll(somebodyElses, 0o755); errorValue != nil {
		t.Fatal(errorValue)
	}

	keep(t, share)
	if _, errorValue := os.Stat(filepath.Join(share.Root, "scripted")); !os.IsNotExist(errorValue) {
		t.Fatalf("an uninstalled plugin is still placed: %v", errorValue)
	}
	if _, errorValue := os.Stat(somebodyElses); errorValue != nil {
		t.Fatalf("the share removed a directory it never placed: %v", errorValue)
	}
}

func TestTheShareRefusesACheckoutThatCallsItselfAnotherPlugin(t *testing.T) {
	share, _ := newScriptedShare(t)
	renamed := installedAt(firstCommit)
	renamed.Name = "renamed"
	if errorValue := share.Keep(context.Background(), []InstalledPlugin{renamed}); errorValue == nil || !strings.Contains(errorValue.Error(), "is called scripted, not renamed") {
		t.Fatalf("error = %v", errorValue)
	}
	if entries, _ := os.ReadDir(share.Root); len(entries) != 0 {
		t.Fatalf("a refused checkout left %d entries", len(entries))
	}
}

func TestTheShareRefusesARecordedNameThatIsNoDirectoryNameBeforeFetching(t *testing.T) {
	share, fetcher := newScriptedShare(t)
	escaping := installedAt(firstCommit)
	escaping.Name = "../scripted"
	if errorValue := share.Keep(context.Background(), []InstalledPlugin{escaping}); errorValue == nil {
		t.Fatal("a name that leaves the share was taken")
	}
	if len(fetcher.fetched) != 0 {
		t.Fatalf("fetched %v for a name that leaves the share", fetcher.fetched)
	}
}

func TestAPluginWhoseNameIsNoDirectoryNameIsNotRead(t *testing.T) {
	directory := pluginDirectory(t, map[string]string{
		PluginManifestFileName: strings.Replace(pluginManifestDocument, `"name":"scripted"`, `"name":"Scripted Plugin"`, 1),
	})
	if _, errorValue := ReadPlugin(directory); errorValue == nil || !strings.Contains(errorValue.Error(), "lowercase letters") {
		t.Fatalf("error = %v", errorValue)
	}
}
