package externalplugintest

import (
	"encoding/pem"
	"net/http/cgi"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

type ServedRepository struct {
	Address   string
	Commit    string
	authority string
	working   string
}

func Git(t *testing.T, directory string, arguments ...string) string {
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

func ServeRepository(t *testing.T, files map[string]string) ServedRepository {
	t.Helper()
	return ServeRepositoryWithLinks(t, files, nil)
}

func ServeRepositoryWithLinks(t *testing.T, files map[string]string, links map[string]string) ServedRepository {
	t.Helper()
	projectRoot := t.TempDir()
	working := filepath.Join(projectRoot, "plugins")
	os.MkdirAll(working, 0o755)
	Git(t, working, "init", "--quiet")
	for name, content := range files {
		target := filepath.Join(working, filepath.FromSlash(name))
		os.MkdirAll(filepath.Dir(target), 0o755)
		os.WriteFile(target, []byte(content), 0o644)
	}
	for name, linkTarget := range links {
		os.Symlink(linkTarget, filepath.Join(working, filepath.FromSlash(name)))
	}
	Git(t, working, "add", "-A")
	Git(t, working, "commit", "--quiet", "-m", "plugin")
	commit := Git(t, working, "rev-parse", "HEAD")
	Git(t, working, "config", "uploadpack.allowAnySHA1InWant", "true")
	Git(t, working, "config", "uploadpack.allowFilter", "true")
	Git(t, working, "config", "http.receivepack", "false")
	executable := Git(t, working, "--exec-path")
	server := httptest.NewTLSServer(&cgi.Handler{
		Path: filepath.Join(executable, "git-http-backend"),
		Env:  []string{"GIT_PROJECT_ROOT=" + projectRoot, "GIT_HTTP_EXPORT_ALL=1"},
	})
	t.Cleanup(server.Close)
	authority := filepath.Join(t.TempDir(), "authority.pem")
	os.WriteFile(authority, pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: server.Certificate().Raw}), 0o644)
	return ServedRepository{Address: server.URL + "/plugins/.git", Commit: commit, authority: authority, working: working}
}

func (repository ServedRepository) FetchEnvironment() []string {
	return []string{"GIT_SSL_CAINFO=" + repository.authority}
}

func (repository ServedRepository) Tag(t *testing.T, name string, commit string) {
	t.Helper()
	Git(t, repository.working, "tag", "--annotate", "-m", name, name, commit)
}

func (repository ServedRepository) CommitOnBranch(t *testing.T, branch string) string {
	t.Helper()
	Git(t, repository.working, "switch", "--quiet", "-c", branch)
	Git(t, repository.working, "commit", "--quiet", "--allow-empty", "-m", "next")
	commit := Git(t, repository.working, "rev-parse", "HEAD")
	Git(t, repository.working, "switch", "--quiet", "-")
	return commit
}
