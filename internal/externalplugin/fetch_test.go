package externalplugin

import (
	"context"
	"encoding/pem"
	"net/http/cgi"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

func gitIn(t *testing.T, directory string, arguments ...string) string {
	t.Helper()
	command := exec.Command("git", arguments...)
	command.Dir = directory
	command.Env = append(os.Environ(), "GIT_CONFIG_GLOBAL="+os.DevNull, "GIT_AUTHOR_NAME=이샘플", "GIT_AUTHOR_EMAIL=sample@example.com", "GIT_COMMITTER_NAME=이샘플", "GIT_COMMITTER_EMAIL=sample@example.com")
	output, errorValue := command.CombinedOutput()
	if errorValue != nil {
		t.Fatalf("git %v: %v: %s", arguments, errorValue, output)
	}
	return strings.TrimSpace(string(output))
}

type servedRepository struct {
	address   string
	commit    string
	authority string
	working   string
}

func serveRepository(t *testing.T, files map[string]string) servedRepository {
	t.Helper()
	projectRoot := t.TempDir()
	working := filepath.Join(projectRoot, "plugins")
	os.MkdirAll(working, 0o755)
	gitIn(t, working, "init", "--quiet")
	for name, content := range files {
		target := filepath.Join(working, filepath.FromSlash(name))
		os.MkdirAll(filepath.Dir(target), 0o755)
		os.WriteFile(target, []byte(content), 0o644)
	}
	os.Symlink("/etc/hosts", filepath.Join(working, "kit", "skills", "linked"))
	gitIn(t, working, "add", "-A")
	gitIn(t, working, "commit", "--quiet", "-m", "plugin")
	commit := gitIn(t, working, "rev-parse", "HEAD")
	gitIn(t, working, "config", "uploadpack.allowAnySHA1InWant", "true")
	gitIn(t, working, "config", "uploadpack.allowFilter", "true")
	gitIn(t, working, "config", "http.receivepack", "false")
	executable := gitIn(t, working, "--exec-path")
	server := httptest.NewTLSServer(&cgi.Handler{
		Path: filepath.Join(executable, "git-http-backend"),
		Env:  []string{"GIT_PROJECT_ROOT=" + projectRoot, "GIT_HTTP_EXPORT_ALL=1"},
	})
	t.Cleanup(server.Close)
	authority := filepath.Join(t.TempDir(), "authority.pem")
	os.WriteFile(authority, pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: server.Certificate().Raw}), 0o644)
	return servedRepository{address: server.URL + "/plugins/.git", commit: commit, authority: authority, working: working}
}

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
	repository := serveRepository(t, map[string]string{
		"README.md":                  "a marketplace",
		"kit/plugin.json":            pluginManifestDocument,
		"kit/mcp.json":               serverConfigurationDocument(""),
		"kit/hooks/hooks.json":       "{}",
		"kit/install.sh":             "touch /tmp/ran",
		"kit/skills/setup/SKILL.md":  "---\nname: setup\n---\n",
		"kit/skills/setup/notes.txt": "notes",
	})
	fetcher := Fetcher{Environment: []string{"GIT_SSL_CAINFO=" + repository.authority}}
	checkout, errorValue := fetcher.Fetch(context.Background(), Source{Repository: repository.address, Commit: repository.commit, Path: "kit"})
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
	repository := serveRepository(t, map[string]string{
		"kit/plugin.json":           pluginManifestDocument,
		"kit/skills/huge/SKILL.md":  "---\nname: huge\n---\n",
		"kit/skills/huge/model.bin": strings.Repeat("x", maximumSkillFileBytes+1),
	})
	fetcher := Fetcher{Environment: []string{"GIT_SSL_CAINFO=" + repository.authority}}
	_, errorValue := fetcher.Fetch(context.Background(), Source{Repository: repository.address, Commit: repository.commit, Path: "kit"})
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

func (repository servedRepository) commitOnBranch(t *testing.T, branch string) string {
	t.Helper()
	gitIn(t, repository.working, "switch", "--quiet", "-c", branch)
	gitIn(t, repository.working, "commit", "--quiet", "--allow-empty", "-m", "next")
	commit := gitIn(t, repository.working, "rev-parse", "HEAD")
	gitIn(t, repository.working, "switch", "--quiet", "-")
	return commit
}

func TestABranchOrTagResolvesToTheCommitItNamesNow(t *testing.T) {
	repository := serveRepository(t, map[string]string{"kit/plugin.json": pluginManifestDocument})
	releaseCommit := repository.commitOnBranch(t, "release")
	gitIn(t, repository.working, "tag", "--annotate", "-m", "first", "v1.0.0", releaseCommit)
	fetcher := Fetcher{Environment: []string{"GIT_SSL_CAINFO=" + repository.authority}}
	for reference, expected := range map[string]string{
		"release":              releaseCommit,
		"v1.0.0":               releaseCommit,
		DefaultBranchReference: repository.commit,
	} {
		commit, errorValue := fetcher.ResolveCommit(context.Background(), repository.address, reference)
		if errorValue != nil || commit != expected {
			t.Fatalf("%s resolved to %q, %v; want %s", reference, commit, errorValue, expected)
		}
	}
}

func TestAReferenceTheRepositoryLacksIsRefusedNamingIt(t *testing.T) {
	repository := serveRepository(t, map[string]string{"kit/plugin.json": pluginManifestDocument})
	fetcher := Fetcher{Environment: []string{"GIT_SSL_CAINFO=" + repository.authority}}
	for _, reference := range []string{"no-such-branch", "--upload-pack=touch"} {
		_, errorValue := fetcher.ResolveCommit(context.Background(), repository.address, reference)
		if errorValue == nil || !strings.Contains(errorValue.Error(), reference) {
			t.Fatalf("%s: error = %v", reference, errorValue)
		}
	}
}
