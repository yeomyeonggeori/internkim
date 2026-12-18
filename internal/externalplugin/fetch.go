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

type MissingDirectoryError struct {
	Repository string
	Commit     string
	Path       string
}

func (missing MissingDirectoryError) Error() string {
	return fmt.Sprintf("%s at commit %s holds no directory %s", missing.Repository, missing.Commit, missing.Path)
}

type keptFile struct {
	pattern string
	limit   int64
}

type treeRead struct {
	source Source
	files  []keptFile
}

type treeEntry struct {
	mode   string
	kind   string
	object string
	path   string
	limit  int64
}

var pluginFiles = []keptFile{
	{pattern: PluginManifestFileName, limit: maximumManifestBytes},
	{pattern: ServerConfigurationFileName, limit: maximumServerConfigurationBytes},
	{pattern: SkillsDirectoryName + "/", limit: maximumSkillFileBytes},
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
	return fetcher.read(ctx, treeRead{source: source, files: pluginFiles})
}

func (fetcher Fetcher) read(ctx context.Context, request treeRead) (Checkout, error) {
	fetchContext, cancel := context.WithTimeout(ctx, fetchTimeout)
	defer cancel()
	git, errorValue := fetcher.repositoryOf(fetchContext, request.source.Repository)
	if errorValue != nil {
		return Checkout{}, errorValue
	}
	defer os.RemoveAll(git.repositoryDirectory)
	entries, errorValue := git.keptEntriesAt(fetchContext, request)
	if errorValue != nil {
		return Checkout{}, errorValue
	}
	return git.checkoutOf(fetchContext, entries)
}

func (fetcher Fetcher) ResolveCommit(ctx context.Context, repository string, reference string) (string, error) {
	if errorValue := validateRepository(repository); errorValue != nil {
		return "", errorValue
	}
	resolveContext, cancel := context.WithTimeout(ctx, fetchTimeout)
	defer cancel()
	git, errorValue := fetcher.repositoryOf(resolveContext, repository)
	if errorValue != nil {
		return "", errorValue
	}
	defer os.RemoveAll(git.repositoryDirectory)
	return git.commitNamedBy(resolveContext, repository, reference)
}

func (fetcher Fetcher) repositoryOf(ctx context.Context, repository string) (gitRunner, error) {
	account, errorValue := fetchAccountNamed(fetcher.AccountName)
	if errorValue != nil {
		return gitRunner{}, errorValue
	}
	repositoryDirectory, errorValue := account.temporaryDirectory("internkim-plugin-fetch-")
	if errorValue != nil {
		return gitRunner{}, errorValue
	}
	git := gitRunner{fetcher: fetcher, account: account, repositoryDirectory: repositoryDirectory}
	if errorValue := git.initializeWithPromisor(ctx, repository); errorValue != nil {
		os.RemoveAll(repositoryDirectory)
		return gitRunner{}, errorValue
	}
	return git, nil
}

type gitRunner struct {
	fetcher             Fetcher
	account             fetchAccount
	repositoryDirectory string
}

func (git gitRunner) initializeWithPromisor(ctx context.Context, repository string) error {
	if _, errorValue := git.run(ctx, "init", "--quiet", "--template=", "."); errorValue != nil {
		return errorValue
	}
	for _, setting := range [][2]string{
		{"remote.origin.url", repository},
		{"remote.origin.promisor", "true"},
		{"remote.origin.partialclonefilter", "blob:none"},
	} {
		if _, errorValue := git.run(ctx, "config", setting[0], setting[1]); errorValue != nil {
			return errorValue
		}
	}
	return nil
}

func (git gitRunner) commitNamedBy(ctx context.Context, repository string, reference string) (string, error) {
	if _, errorValue := git.run(ctx, "check-ref-format", "--allow-onelevel", reference); errorValue != nil {
		return "", fmt.Errorf("%q is not a branch or tag name", reference)
	}
	if errorValue := git.fetch(ctx, reference); errorValue != nil {
		return "", fmt.Errorf("reading %q from %s: %w", reference, repository, errorValue)
	}
	output, errorValue := git.run(ctx, "rev-parse", "--verify", "--end-of-options", "FETCH_HEAD^{commit}")
	if errorValue != nil {
		return "", fmt.Errorf("%q in %s names no commit: %w", reference, repository, errorValue)
	}
	commit := strings.TrimSpace(string(output))
	if !commitPattern.MatchString(commit) {
		return "", fmt.Errorf("git rev-parse answered %q for %q, which is not a full commit hash", commit, reference)
	}
	return commit, nil
}

func (git gitRunner) fetch(ctx context.Context, wanted string) error {
	_, errorValue := git.run(ctx, "fetch", "--quiet", "--depth=1", "--no-tags", "--filter=blob:none", "--", "origin", wanted)
	return errorValue
}

func (git gitRunner) keptEntriesAt(ctx context.Context, request treeRead) ([]treeEntry, error) {
	source := request.source
	if errorValue := git.fetch(ctx, source.Commit); errorValue != nil {
		return nil, fmt.Errorf("fetching %s at %s: %w", source.Repository, source.Commit, errorValue)
	}
	if errorValue := git.requireDirectory(ctx, source); errorValue != nil {
		return nil, errorValue
	}
	if errorValue := git.checkOutSparsely(ctx, request); errorValue != nil {
		return nil, fmt.Errorf("checking out %s at %s: %w", displayedPath(source), source.Commit, errorValue)
	}
	listing, errorValue := git.run(ctx, "ls-tree", "-r", "-z", treeOf(source))
	if errorValue != nil {
		return nil, fmt.Errorf("reading %s at %s: %w", displayedPath(source), source.Commit, errorValue)
	}
	return keptEntriesOf(listing, request.files)
}

func (git gitRunner) requireDirectory(ctx context.Context, source Source) error {
	if source.Path == "" {
		return nil
	}
	listing, errorValue := git.run(ctx, "ls-tree", "-z", source.Commit, "--", source.Path)
	if errorValue != nil {
		return fmt.Errorf("reading %s at %s: %w", source.Path, source.Commit, errorValue)
	}
	entry, errorValue := treeEntryOf(string(bytes.TrimRight(listing, "\x00")))
	if errorValue != nil || entry.kind != "tree" || entry.path != source.Path {
		return MissingDirectoryError{Repository: source.Repository, Commit: source.Commit, Path: source.Path}
	}
	return nil
}

func (git gitRunner) checkOutSparsely(ctx context.Context, request treeRead) error {
	arguments := []string{"sparse-checkout", "set", "--no-cone"}
	for _, file := range request.files {
		arguments = append(arguments, "/"+path.Join(request.source.Path, file.pattern)+trailingSlashOf(file.pattern))
	}
	if _, errorValue := git.run(ctx, arguments...); errorValue != nil {
		return errorValue
	}
	_, errorValue := git.run(ctx, "checkout", "--quiet", "--detach", request.source.Commit)
	return errorValue
}

func trailingSlashOf(pattern string) string {
	if strings.HasSuffix(pattern, "/") {
		return "/"
	}
	return ""
}

func (git gitRunner) checkoutOf(ctx context.Context, entries []treeEntry) (Checkout, error) {
	directory, errorValue := os.MkdirTemp("", "internkim-plugin-")
	if errorValue != nil {
		return Checkout{}, errorValue
	}
	checkout := Checkout{Directory: directory}
	var totalBytes int64
	for _, entry := range entries {
		size, errorValue := git.copyEntry(ctx, entry, directory)
		totalBytes += size
		if errorValue == nil && totalBytes > maximumCheckoutBytes {
			errorValue = fmt.Errorf("the plugin keeps more than the %d bytes a plugin may", maximumCheckoutBytes)
		}
		if errorValue != nil {
			checkout.Remove()
			return Checkout{}, errorValue
		}
	}
	return checkout, nil
}

func (git gitRunner) copyEntry(ctx context.Context, entry treeEntry, directory string) (int64, error) {
	content, errorValue := git.run(ctx, "cat-file", "blob", entry.object)
	if errorValue != nil {
		return 0, fmt.Errorf("reading %s: %w", entry.path, errorValue)
	}
	size := int64(len(content))
	if size > entry.limit {
		return size, fmt.Errorf("%s is %d bytes, more than the %d a plugin's %s may be", entry.path, size, entry.limit, path.Base(entry.path))
	}
	target := filepath.Join(directory, filepath.FromSlash(entry.path))
	if errorValue := os.MkdirAll(filepath.Dir(target), 0o755); errorValue != nil {
		return size, errorValue
	}
	return size, os.WriteFile(target, content, 0o644)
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

func keptEntriesOf(listing []byte, files []keptFile) ([]treeEntry, error) {
	entries := []treeEntry{}
	for _, record := range bytes.Split(bytes.TrimRight(listing, "\x00"), []byte{0}) {
		if len(record) == 0 {
			continue
		}
		entry, errorValue := treeEntryOf(string(record))
		if errorValue != nil {
			return nil, errorValue
		}
		limit, isKept := limitOf(entry, files)
		if !isKept {
			continue
		}
		entry.limit = limit
		entries = append(entries, entry)
	}
	if len(entries) > maximumCheckoutFiles {
		return nil, fmt.Errorf("the plugin keeps %d files, more than the %d a plugin may", len(entries), maximumCheckoutFiles)
	}
	return entries, nil
}

func treeEntryOf(record string) (treeEntry, error) {
	description, entryPath, isFound := strings.Cut(record, "\t")
	fields := strings.Fields(description)
	if !isFound || len(fields) != 3 {
		return treeEntry{}, fmt.Errorf("git ls-tree answered %q, which is not an entry", record)
	}
	return treeEntry{mode: fields[0], kind: fields[1], object: fields[2], path: entryPath}, nil
}

func limitOf(entry treeEntry, files []keptFile) (int64, bool) {
	isRegularFile := entry.kind == "blob" && (entry.mode == "100644" || entry.mode == "100755")
	if !isRegularFile {
		return 0, false
	}
	for _, file := range files {
		if isKeptBy(file.pattern, entry.path) {
			return file.limit, true
		}
	}
	return 0, false
}

func isKeptBy(pattern string, entryPath string) bool {
	if strings.HasSuffix(pattern, "/") {
		return strings.HasPrefix(entryPath, pattern)
	}
	isMatched, errorValue := path.Match(pattern, entryPath)
	return errorValue == nil && isMatched
}
