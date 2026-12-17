package externalplugin

import (
	"bytes"
	"context"
	"fmt"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"
)

const (
	PluginManifestFileName          = "plugin.json"
	maximumManifestBytes            = 64 << 10
	maximumServerConfigurationBytes = 256 << 10
	maximumSkillFileBytes           = 1 << 20
	maximumCheckoutBytes            = 8 << 20
	maximumCheckoutFiles            = 256
	fetchTimeout                    = 2 * time.Minute
)

const DefaultBranchReference = "HEAD"

var commitPattern = regexp.MustCompile(`^([0-9a-f]{40}|[0-9a-f]{64})$`)

type Source struct {
	Repository string
	Commit     string
	Path       string
}

type Fetcher struct {
	GitPath     string
	AccountName string
	Environment []string
}

type Checkout struct {
	Directory string
}

type treeEntry struct {
	mode   string
	kind   string
	object string
	size   int64
	path   string
}

func (source Source) Validate() error {
	if errorValue := validateRepository(source.Repository); errorValue != nil {
		return errorValue
	}
	if !commitPattern.MatchString(source.Commit) {
		return fmt.Errorf("commit %q is not a full commit hash", source.Commit)
	}
	if source.Path == "" {
		return nil
	}
	if path.IsAbs(source.Path) || path.Clean(source.Path) != source.Path || source.Path == "." || strings.HasPrefix(source.Path, "..") {
		return fmt.Errorf("path %q is not a directory inside the repository, written without a leading or trailing slash", source.Path)
	}
	return nil
}

func validateRepository(repository string) error {
	if !isSecureAddress(repository) {
		return fmt.Errorf("repository %q is not an https address", repository)
	}
	return nil
}

func (checkout Checkout) Remove() error {
	return os.RemoveAll(checkout.Directory)
}

func (fetcher Fetcher) Fetch(ctx context.Context, source Source) (Checkout, error) {
	if errorValue := source.Validate(); errorValue != nil {
		return Checkout{}, errorValue
	}
	git, errorValue := fetcher.emptyRepository()
	if errorValue != nil {
		return Checkout{}, errorValue
	}
	defer os.RemoveAll(git.repositoryDirectory)
	fetchContext, cancel := context.WithTimeout(ctx, fetchTimeout)
	defer cancel()
	entries, errorValue := git.keptEntriesAt(fetchContext, source)
	if errorValue != nil {
		return Checkout{}, errorValue
	}
	return git.checkoutOf(fetchContext, entries)
}

func (fetcher Fetcher) ResolveCommit(ctx context.Context, repository string, reference string) (string, error) {
	if errorValue := validateRepository(repository); errorValue != nil {
		return "", errorValue
	}
	git, errorValue := fetcher.emptyRepository()
	if errorValue != nil {
		return "", errorValue
	}
	defer os.RemoveAll(git.repositoryDirectory)
	resolveContext, cancel := context.WithTimeout(ctx, fetchTimeout)
	defer cancel()
	return git.commitNamedBy(resolveContext, repository, reference)
}

func (fetcher Fetcher) emptyRepository() (gitRunner, error) {
	account, errorValue := fetchAccountNamed(fetcher.AccountName)
	if errorValue != nil {
		return gitRunner{}, errorValue
	}
	repositoryDirectory, errorValue := account.temporaryDirectory("internkim-plugin-fetch-")
	if errorValue != nil {
		return gitRunner{}, errorValue
	}
	return gitRunner{fetcher: fetcher, account: account, repositoryDirectory: repositoryDirectory}, nil
}

type gitRunner struct {
	fetcher             Fetcher
	account             fetchAccount
	repositoryDirectory string
}

func (git gitRunner) commitNamedBy(ctx context.Context, repository string, reference string) (string, error) {
	if _, errorValue := git.run(ctx, "check-ref-format", "--allow-onelevel", reference); errorValue != nil {
		return "", fmt.Errorf("%q is not a branch or tag name", reference)
	}
	if errorValue := git.fetch(ctx, repository, reference); errorValue != nil {
		return "", fmt.Errorf("reading %q from %s: %w", reference, repository, errorValue)
	}
	output, errorValue := git.run(ctx, "--git-dir", git.repositoryDirectory, "rev-parse", "--verify", "--end-of-options", "FETCH_HEAD^{commit}")
	if errorValue != nil {
		return "", fmt.Errorf("%q in %s names no commit: %w", reference, repository, errorValue)
	}
	commit := strings.TrimSpace(string(output))
	if !commitPattern.MatchString(commit) {
		return "", fmt.Errorf("git rev-parse answered %q for %q, which is not a full commit hash", commit, reference)
	}
	return commit, nil
}

func (git gitRunner) fetch(ctx context.Context, repository string, wanted string) error {
	if _, errorValue := git.run(ctx, "init", "--quiet", "--bare", "--template=", git.repositoryDirectory); errorValue != nil {
		return errorValue
	}
	_, errorValue := git.run(ctx, "--git-dir", git.repositoryDirectory, "fetch", "--quiet", "--depth=1", "--no-tags", "--", repository, wanted)
	return errorValue
}

func (git gitRunner) keptEntriesAt(ctx context.Context, source Source) ([]treeEntry, error) {
	if errorValue := git.fetch(ctx, source.Repository, source.Commit); errorValue != nil {
		return nil, fmt.Errorf("fetching %s at %s: %w", source.Repository, source.Commit, errorValue)
	}
	listing, errorValue := git.run(ctx, "--git-dir", git.repositoryDirectory, "ls-tree", "-r", "-l", "-z", treeOf(source))
	if errorValue != nil {
		return nil, fmt.Errorf("reading %s at %s: %w", displayedPath(source), source.Commit, errorValue)
	}
	return keptEntriesOf(listing)
}

func (git gitRunner) checkoutOf(ctx context.Context, entries []treeEntry) (Checkout, error) {
	directory, errorValue := os.MkdirTemp("", "internkim-plugin-")
	if errorValue != nil {
		return Checkout{}, errorValue
	}
	checkout := Checkout{Directory: directory}
	for _, entry := range entries {
		if errorValue := git.copyEntry(ctx, entry, directory); errorValue != nil {
			checkout.Remove()
			return Checkout{}, errorValue
		}
	}
	return checkout, nil
}

func (git gitRunner) copyEntry(ctx context.Context, entry treeEntry, directory string) error {
	content, errorValue := git.run(ctx, "--git-dir", git.repositoryDirectory, "cat-file", "blob", entry.object)
	if errorValue != nil {
		return fmt.Errorf("reading %s: %w", entry.path, errorValue)
	}
	if int64(len(content)) != entry.size {
		return fmt.Errorf("%s read %d bytes where its tree names %d", entry.path, len(content), entry.size)
	}
	target := filepath.Join(directory, filepath.FromSlash(entry.path))
	if errorValue := os.MkdirAll(filepath.Dir(target), 0o755); errorValue != nil {
		return errorValue
	}
	return os.WriteFile(target, content, 0o644)
}

func (git gitRunner) run(ctx context.Context, arguments ...string) ([]byte, error) {
	command := exec.CommandContext(ctx, git.executable(), arguments...)
	command.Dir = git.repositoryDirectory
	command.Env = git.environment()
	command.SysProcAttr = git.account.processAttributes()
	var output, failure bytes.Buffer
	command.Stdout = &output
	command.Stderr = &failure
	if errorValue := command.Run(); errorValue != nil {
		return nil, fmt.Errorf("git %s: %w: %s", arguments[0], errorValue, strings.TrimSpace(failure.String()))
	}
	return output.Bytes(), nil
}

func (git gitRunner) executable() string {
	if git.fetcher.GitPath != "" {
		return git.fetcher.GitPath
	}
	return "git"
}

func (git gitRunner) environment() []string {
	environment := []string{
		"PATH=" + os.Getenv("PATH"),
		"HOME=" + git.repositoryDirectory,
		"LANG=C",
		"GIT_TERMINAL_PROMPT=0",
		"GIT_CONFIG_NOSYSTEM=1",
		"GIT_CONFIG_GLOBAL=" + os.DevNull,
		"GIT_ALLOW_PROTOCOL=https",
	}
	return append(environment, git.fetcher.Environment...)
}

func treeOf(source Source) string {
	if source.Path == "" {
		return source.Commit
	}
	return source.Commit + ":" + source.Path
}

func displayedPath(source Source) string {
	if source.Path == "" {
		return "the repository's root"
	}
	return source.Path
}

func keptEntriesOf(listing []byte) ([]treeEntry, error) {
	entries := []treeEntry{}
	var totalBytes int64
	for _, record := range bytes.Split(bytes.TrimRight(listing, "\x00"), []byte{0}) {
		entry, errorValue := treeEntryOf(string(record))
		if errorValue != nil {
			return nil, errorValue
		}
		limit, isKept := sizeLimitOf(entry)
		if !isKept {
			continue
		}
		if entry.size > limit {
			return nil, fmt.Errorf("%s is %d bytes, more than the %d a plugin's %s may be", entry.path, entry.size, limit, path.Base(entry.path))
		}
		totalBytes += entry.size
		entries = append(entries, entry)
	}
	if len(entries) > maximumCheckoutFiles || totalBytes > maximumCheckoutBytes {
		return nil, fmt.Errorf("the plugin keeps %d files and %d bytes, more than the %d files and %d bytes a plugin may", len(entries), totalBytes, maximumCheckoutFiles, maximumCheckoutBytes)
	}
	return entries, nil
}

func treeEntryOf(record string) (treeEntry, error) {
	description, entryPath, isFound := strings.Cut(record, "\t")
	fields := strings.Fields(description)
	if !isFound || len(fields) != 4 {
		return treeEntry{}, fmt.Errorf("git ls-tree answered %q, which is not an entry", record)
	}
	size, errorValue := strconv.ParseInt(fields[3], 10, 64)
	if fields[1] != "blob" {
		size, errorValue = 0, nil
	}
	if errorValue != nil {
		return treeEntry{}, fmt.Errorf("git ls-tree answered size %q for %s", fields[3], entryPath)
	}
	return treeEntry{mode: fields[0], kind: fields[1], object: fields[2], size: size, path: entryPath}, nil
}

func sizeLimitOf(entry treeEntry) (int64, bool) {
	isRegularFile := entry.kind == "blob" && (entry.mode == "100644" || entry.mode == "100755")
	switch {
	case !isRegularFile:
		return 0, false
	case entry.path == PluginManifestFileName:
		return maximumManifestBytes, true
	case entry.path == ServerConfigurationFileName:
		return maximumServerConfigurationBytes, true
	case strings.HasPrefix(entry.path, SkillsDirectoryName+"/"):
		return maximumSkillFileBytes, true
	default:
		return 0, false
	}
}
