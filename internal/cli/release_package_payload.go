package cli

import (
	"archive/tar"
	"compress/gzip"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"

	"github.com/goreleaser/nfpm/v2/files"

	"github.com/yeomyeonggeori/internkim/internal/hostupdate"
	"github.com/yeomyeonggeori/internkim/internal/runtime/blueclaw"
)

// The company host's payload, which every package format carries. Everything it
// declares is read from internal/runtime/blueclaw: the dependencies from
// HostPackageDependsWithLibraries, the units from CompanyPackageUnits, the paths from the same constants those units name. Nothing
// about the package is written twice, and nothing about it is written in YAML — the
// declaration goes straight into nfpm.Info, so there is no configuration file to drift
// away from the code that would have generated it.
const (
	packageDescription = `internkim company host

The agent, the messenger relay and the screen a company signs into, as systemd
services on an ordinary Linux machine. The package installs the programs and
the units; ` + "`internkim install`" + ` gives it a company to run, and until it has one
every unit stays inactive rather than restarting into a failure.`

	// tools/native_install_rig.py looks here for the package it judges, so the two
	// halves meet without either naming the other.
	defaultPackageDirectory = ".artifacts/native-package"

	payloadCacheDirectory = ".dependency/host-payload"

	documentConversionLockPath = "assets/document-conversion/requirements.txt"

	packageLicense = "Apache-2.0"
)

type packageTarget struct {
	Architecture   string
	GoArchitecture string
	ELFMachine     string
}

var packageTargets = []packageTarget{
	{Architecture: "arm64", GoArchitecture: "arm64", ELFMachine: "aarch64"},
	{Architecture: "amd64", GoArchitecture: "amd64", ELFMachine: "x86-64"},
}

// packagedFile is one path the package owns.
type packagedFile struct {
	SourcePath      string
	Destination     string
	Mode            os.FileMode
	IsConfiguration bool
	IsDirectoryTree bool
}

func packageTargetsNamed(requested string) ([]packageTarget, error) {
	if requested == "" {
		return packageTargets, nil
	}
	chosen := []packageTarget{}
	for _, name := range strings.Split(requested, ",") {
		name = strings.TrimSpace(name)
		found := false
		for _, target := range packageTargets {
			if target.Architecture == name {
				chosen = append(chosen, target)
				found = true
			}
		}
		if !found {
			return nil, fmt.Errorf("no package is built for %q; the architectures are arm64 and amd64", name)
		}
	}
	return chosen, nil
}

// linuxPayload is what one architecture's packages carry and the libraries
// its programs need from the distribution.
type linuxPayload struct {
	Contents  files.Contents
	Libraries []blueclaw.DeclaredLibrary
}

func packageContents(repositoryRootPath string, target packageTarget, version string, stagingPath string, output io.Writer) (linuxPayload, error) {
	packaged, errorValue := packagedFiles(repositoryRootPath, target, version, stagingPath, output)
	if errorValue != nil {
		return linuxPayload{}, errorValue
	}
	libraries, errorValue := librariesThePackageNeeds(packaged)
	if errorValue != nil {
		return linuxPayload{}, errorValue
	}
	return linuxPayload{Contents: contentsFor(packaged), Libraries: libraries}, nil
}

func packagedFiles(repositoryRootPath string, target packageTarget, version string, stagingPath string, output io.Writer) ([]packagedFile, error) {
	packaged := []packagedFile{}
	programs, errorValue := buildPackagedPrograms(repositoryRootPath, target, version, stagingPath, output)
	if errorValue != nil {
		return nil, errorValue
	}
	packaged = append(packaged, programs...)
	rendered, errorValue := writeRenderedFiles(stagingPath)
	if errorValue != nil {
		return nil, errorValue
	}
	packaged = append(packaged, rendered...)
	carried, errorValue := carriedTrees(repositoryRootPath, stagingPath)
	if errorValue != nil {
		return nil, errorValue
	}
	packaged = append(packaged, carried...)
	font, errorValue := carriedFont(repositoryRootPath, output)
	if errorValue != nil {
		return nil, errorValue
	}
	packaged = append(packaged, font...)
	return append(packaged, carriedInstallScript(repositoryRootPath)), nil
}

func librariesThePackageNeeds(packaged []packagedFile) ([]blueclaw.DeclaredLibrary, error) {
	linked, errorValue := linkedLibrariesOf(packaged)
	if errorValue != nil {
		return nil, errorValue
	}
	return blueclaw.DeclareLinkedLibraries(linked)
}

const publishedInstallScriptPath = "web/static/install.sh"

func carriedInstallScript(repositoryRootPath string) packagedFile {
	return packagedFile{
		SourcePath:  filepath.Join(repositoryRootPath, publishedInstallScriptPath),
		Destination: hostupdate.PackagedInstallScriptPath,
		Mode:        0o755,
	}
}

// carriedFont is the Hangul face and the license that has to travel with it.
func carriedFont(repositoryRootPath string, output io.Writer) ([]packagedFile, error) {
	destinations := []string{blueclaw.CompanyPackageDocumentFontPath, blueclaw.CompanyPackageDocumentFontLicensePath}
	downloads := blueclaw.DocumentFontDownloads()
	packaged := []packagedFile{}
	for index, download := range downloads {
		downloadedPath, errorValue := fetchPinnedPayload(repositoryRootPath, blueclaw.HostPayloadDownload{
			ProgramName: download.Name, Version: "pinned", URL: download.URL, SHA256: download.SHA256,
		}, output)
		if errorValue != nil {
			return nil, errorValue
		}
		packaged = append(packaged, packagedFile{SourcePath: downloadedPath, Destination: destinations[index], Mode: 0o644})
	}
	return packaged, nil
}

func contentsFor(packaged []packagedFile) files.Contents {
	contents := files.Contents{}
	for _, file := range packaged {
		content := &files.Content{
			Source:      file.SourcePath,
			Destination: file.Destination,
			FileInfo:    &files.ContentFileInfo{Owner: "root", Group: "root", Mode: file.Mode},
		}
		switch {
		case file.IsConfiguration:
			content.Type = files.TypeConfigNoReplace
		case file.IsDirectoryTree:
			content.Type = files.TypeTree
		}
		contents = append(contents, content)
	}
	for _, directory := range ownedDirectories() {
		contents = append(contents, &files.Content{
			Destination: directory.Destination,
			Type:        files.TypeDir,
			FileInfo:    &files.ContentFileInfo{Owner: "root", Group: "root", Mode: directory.Mode},
		})
	}
	return contents
}

// ownedDirectories are the trees §5 puts on disk. The state root is 0700 because
// what lands under it is a company's identity on the plane and the seed that signs a
// message under a person's own name, and the bucket directory is 0750 root:root to
// keep attachments away from the unprivileged task users sharing the box. The bucket
// is a directory because versitygw's posix backend serves one as a bucket; it is what
// `mc mb` used to do.
func ownedDirectories() []packagedFile {
	directories := []packagedFile{}
	for _, directory := range blueclaw.CompanyHostStateDirectories() {
		directories = append(directories, packagedFile{Destination: directory.Path, Mode: directory.Mode})
	}
	return append(directories,
		packagedFile{Destination: blueclaw.CompanyHostConfigurationRoot, Mode: 0o755},
		packagedFile{Destination: blueclaw.CompanyPackageHelperRoot, Mode: 0o755},
	)
}

// packagedGoPrograms are this repository's own binaries and blueclaw's, each named by the
// constant the units use, so a rename cannot leave the package shipping a program no
// unit starts.
type packagedGoProgram struct {
	Name        string
	ModuleRoot  string
	Package     string
	Mode        os.FileMode
	Destination string
}

// InstalledPath is /usr/bin unless the program says otherwise, because that is
// where a program a person types belongs and where a package manager is allowed to write.
func (program packagedGoProgram) InstalledPath() string {
	if program.Destination != "" {
		return program.Destination
	}
	return packageLayout.BinaryPath(program.Name)
}

func packagedGoPrograms() []packagedGoProgram {
	return []packagedGoProgram{
		// The control command the package is named after. `internkim install`
		// gives this box a company; until it has one, every unit's condition is
		// unmet and nothing runs.
		{Name: blueclaw.CompanyPackageName, Package: "./cmd/internkim-host", Mode: 0o755},
		{Name: blueclaw.CapabilitydName, Package: "./cmd/internkim-capabilityd", Mode: 0o755},
		{Name: blueclaw.AdmindName, Package: "./cmd/internkim-admind", Mode: 0o755},
		{Name: blueclaw.MaildName, Package: "./cmd/internkim-maild", Mode: 0o755},
		{Name: blueclaw.BlueclawName, ModuleRoot: blueclaw.BlueclawSubmodulePath, Package: "./cmd/blueclaw", Mode: 0o755},
		// The helper is what lets an unprivileged blueclaw act as the person who
		// asked. It is the one setuid file in the package, and the one program
		// that does not go in /usr/bin: nobody runs it from a shell, and the
		// runtime document the prepare script renders names where it is.
		{
			Name:        blueclaw.POSIXHelperProgramName,
			ModuleRoot:  blueclaw.BlueclawSubmodulePath,
			Package:     "./cmd/blueclaw-posix-helper",
			Mode:        os.ModeSetuid | 0o755,
			Destination: packageLayout.POSIXHelperPath(),
		},
	}
}

type packagedBunProgram struct {
	Name           string
	WorkingRoot    string
	EntryPoint     string
	InstallFilter  string
	InstallWorking string
}

func packagedBunPrograms() []packagedBunProgram {
	return []packagedBunProgram{
		{
			Name:           blueclaw.RelayName,
			WorkingRoot:    "host/relay",
			EntryPoint:     "relay.ts",
			InstallWorking: "host/relay",
		},
		{
			Name:           blueclaw.ChatdName,
			WorkingRoot:    blueclaw.BlueclawSubmodulePath + "/chatd",
			EntryPoint:     "src/main.ts",
			InstallFilter:  "./chatd",
			InstallWorking: blueclaw.BlueclawSubmodulePath,
		},
	}
}

func buildPackagedPrograms(repositoryRootPath string, target packageTarget, version string, stagingPath string, output io.Writer) ([]packagedFile, error) {
	packaged, errorValue := messengerPrograms(repositoryRootPath, target)
	if errorValue != nil {
		return nil, errorValue
	}
	for _, program := range packagedGoPrograms() {
		builtPath := filepath.Join(stagingPath, program.Name)
		if errorValue := crossCompilePackagedProgram(repositoryRootPath, program, target, version, builtPath); errorValue != nil {
			return nil, errorValue
		}
		fmt.Fprintf(output, "  compiled %s for %s\n", program.Name, target.Architecture)
		packaged = append(packaged, packagedFile{
			SourcePath:  builtPath,
			Destination: program.InstalledPath(),
			Mode:        program.Mode,
		})
	}
	for _, program := range packagedBunPrograms() {
		builtPath := filepath.Join(stagingPath, program.Name)
		if errorValue := bundlePackagedBunProgram(repositoryRootPath, program, builtPath); errorValue != nil {
			return nil, errorValue
		}
		fmt.Fprintf(output, "  bundled %s\n", program.Name)
		packaged = append(packaged, packagedFile{
			SourcePath:  builtPath,
			Destination: packageLayout.BinaryPath(program.Name),
			Mode:        0o755,
		})
	}
	vendored, errorValue := vendoredPrograms(repositoryRootPath, target, stagingPath, output)
	if errorValue != nil {
		return nil, errorValue
	}
	packaged = append(packaged, vendored...)
	packaged = append(packaged, packagedFile{
		SourcePath:  filepath.Join(repositoryRootPath, "tools", blueclaw.RenderCompanyRuntimeName),
		Destination: packageLayout.BinaryPath(blueclaw.RenderCompanyRuntimeName),
		Mode:        0o755,
	})
	if errorValue := requirePackagedProgramsFit(packaged, target); errorValue != nil {
		return nil, errorValue
	}
	return packaged, nil
}

// Two packages built from one tree carry one revision, so the build id is the package
// version: it is what the package manager moved, and it is what says whether the process answering
// after an upgrade is the process the upgrade installed.
func crossCompilePackagedProgram(repositoryRootPath string, program packagedGoProgram, target packageTarget, version string, outputPath string) error {
	stamped := "-s -w " + admindStampFlags(version, releaseBinaryRevision(repositoryRootPath))
	command := exec.Command("go", "build", "-trimpath", "-ldflags", stamped, "-o", outputPath, program.Package)
	command.Dir = filepath.Join(repositoryRootPath, program.ModuleRoot)
	command.Env = append(os.Environ(), "GOOS=linux", "GOARCH="+target.GoArchitecture, "CGO_ENABLED=0")
	commandOutput, errorValue := command.CombinedOutput()
	if errorValue != nil {
		return fmt.Errorf("compile %s for %s: %s", program.Name, target.Architecture, strings.TrimSpace(string(commandOutput)))
	}
	return nil
}

func bundlePackagedBunProgram(repositoryRootPath string, program packagedBunProgram, outputPath string) error {
	installArguments := []string{"install", "--frozen-lockfile"}
	if program.InstallFilter != "" {
		installArguments = append(installArguments, "--filter", program.InstallFilter)
	}
	install := exec.Command("bun", installArguments...)
	install.Dir = filepath.Join(repositoryRootPath, program.InstallWorking)
	if commandOutput, errorValue := install.CombinedOutput(); errorValue != nil {
		return fmt.Errorf("resolve %s dependencies: %s", program.Name, strings.TrimSpace(string(commandOutput)))
	}
	build := exec.Command("bun", "build", "--target=bun", "--banner=#!/usr/bin/env bun", "--outfile", outputPath, program.EntryPoint)
	build.Dir = filepath.Join(repositoryRootPath, program.WorkingRoot)
	if commandOutput, errorValue := build.CombinedOutput(); errorValue != nil {
		return fmt.Errorf("bundle %s: %s", program.Name, strings.TrimSpace(string(commandOutput)))
	}
	return os.Chmod(outputPath, 0o755)
}

// The messenger is built by tools/prepare-buzz-relay from a pinned upstream revision
// and lands in a directory per architecture, which blueclaw.BuzzRelayArtifactPathFor
// names. The package carries those files; it does not build Rust. A package for an
// architecture whose directory is missing, holds another one's binaries, or holds
// binaries built at a revision this tree no longer builds is refused rather than
// shipped without the messenger this tree describes.
func messengerPrograms(repositoryRootPath string, target packageTarget) ([]packagedFile, error) {
	artifactDirectory := blueclaw.BuzzRelayArtifactPathFor(target.Architecture)
	if errorValue := requireMessengerRevision(repositoryRootPath, artifactDirectory, "linux-"+target.Architecture); errorValue != nil {
		return nil, errorValue
	}
	packaged := []packagedFile{}
	for _, name := range messengerProgramNames {
		sourcePath := filepath.Join(repositoryRootPath, artifactDirectory, name)
		if errorValue := requireMessengerBinary(sourcePath, name, target); errorValue != nil {
			return nil, errorValue
		}
		packaged = append(packaged, packagedFile{
			SourcePath:  sourcePath,
			Destination: packageLayout.BinaryPath(name),
			Mode:        0o755,
		})
	}
	return packaged, nil
}

func vendoredPrograms(repositoryRootPath string, target packageTarget, stagingPath string, output io.Writer) ([]packagedFile, error) {
	downloads, errorValue := blueclaw.HostPayloadDownloads(target.Architecture)
	if errorValue != nil {
		return nil, errorValue
	}
	packaged := []packagedFile{}
	for _, download := range downloads {
		programPath, errorValue := fetchVendoredProgram(repositoryRootPath, download, stagingPath, output)
		if errorValue != nil {
			return nil, errorValue
		}
		packaged = append(packaged, packagedFile{
			SourcePath:  programPath,
			Destination: packageLayout.BinaryPath(download.ProgramName),
			Mode:        0o755,
		})
	}
	built, errorValue := builtFromSourceTrees(repositoryRootPath, target)
	if errorValue != nil {
		return nil, errorValue
	}
	modelPath, errorValue := fetchPinnedPayload(repositoryRootPath, blueclaw.HostEmbeddingModelDownload(), output)
	if errorValue != nil {
		return nil, errorValue
	}
	model := packagedFile{SourcePath: modelPath, Destination: packageLayout.EmbeddingModelPath(), Mode: 0o644}
	return append(append(packaged, built...), model), nil
}

func builtFromSourceTrees(repositoryRootPath string, target packageTarget) ([]packagedFile, error) {
	prepareTarget := "linux-" + target.Architecture
	packaged := []packagedFile{}
	for _, program := range blueclaw.HostProgramsBuiltFromSource() {
		if !program.IsBuiltFor(prepareTarget) {
			continue
		}
		treePath, errorValue := preparedTree(repositoryRootPath, program, prepareTarget)
		if errorValue != nil {
			return nil, errorValue
		}
		if errorValue := requireDirectoryProgramsFit(treePath, target); errorValue != nil {
			return nil, errorValue
		}
		packaged = append(packaged, packagedFile{
			SourcePath: treePath, Destination: program.TreePathIn(packageLayout), Mode: 0o755, IsDirectoryTree: true,
		})
	}
	return packaged, nil
}

func preparedTree(repositoryRootPath string, program blueclaw.HostBuiltProgram, prepareTarget string) (string, error) {
	if errorValue := requirePreparedRevision(repositoryRootPath, program.PrepareScriptPath,
		program.ProgramName, program.ArtifactPathFor(prepareTarget), prepareTarget); errorValue != nil {
		return "", errorValue
	}
	treePath := filepath.Join(repositoryRootPath, program.ArtifactTreePathFor(prepareTarget))
	if _, errorValue := os.Stat(filepath.Join(treePath, program.ProgramPathInsideTree())); errorValue != nil {
		return "", fmt.Errorf("%s is not built at %s; build it with `%s --target %s`: %w",
			program.ProgramName, treePath, program.PrepareScriptPath, prepareTarget, errorValue)
	}
	return treePath, nil
}

func requireDirectoryProgramsFit(directoryPath string, target packageTarget) error {
	return filepath.WalkDir(directoryPath, func(path string, entry fs.DirEntry, walkError error) error {
		if walkError != nil || !entry.Type().IsRegular() {
			return walkError
		}
		return requireELFFits(path, target)
	})
}

// fetchVendoredProgram is the pinned program's path: the download itself, or
// the program extracted from it into directoryPath.
func fetchVendoredProgram(repositoryRootPath string, download blueclaw.HostPayloadDownload, directoryPath string, output io.Writer) (string, error) {
	downloadedPath, errorValue := fetchPinnedPayload(repositoryRootPath, download, output)
	if errorValue != nil || download.PathInsideArchive == "" {
		return downloadedPath, errorValue
	}
	return extractProgram(downloadedPath, download.PathInsideArchive, filepath.Join(directoryPath, download.ProgramName))
}

func fetchVendoredDirectory(repositoryRootPath string, download blueclaw.HostPayloadDownload, destinationPath string, output io.Writer) error {
	downloadedPath, errorValue := fetchPinnedPayload(repositoryRootPath, download, output)
	if errorValue != nil {
		return errorValue
	}
	if errorValue := os.RemoveAll(destinationPath); errorValue != nil {
		return errorValue
	}
	return extractDirectoryFromGzippedTar(downloadedPath, download.DirectoryInsideArchive, destinationPath)
}

func fetchPinnedPayload(repositoryRootPath string, download blueclaw.HostPayloadDownload, output io.Writer) (string, error) {
	cachePath := filepath.Join(repositoryRootPath, payloadCacheDirectory)
	if errorValue := os.MkdirAll(cachePath, 0o755); errorValue != nil {
		return "", errorValue
	}
	cachedPath := filepath.Join(cachePath, filepath.Base(download.URL))
	if checksum, errorValue := checksumOf(cachedPath); errorValue == nil && checksum == download.SHA256 {
		return cachedPath, nil
	}
	fmt.Fprintf(output, "  fetching %s %s\n", download.ProgramName, download.Version)
	response, errorValue := http.Get(download.URL)
	if errorValue != nil {
		return "", fmt.Errorf("fetch %s %s: %w", download.ProgramName, download.Version, errorValue)
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return "", fmt.Errorf("fetch %s %s: %s answered %s", download.ProgramName, download.Version, download.URL, response.Status)
	}
	file, errorValue := os.Create(cachedPath)
	if errorValue != nil {
		return "", errorValue
	}
	if _, errorValue := io.Copy(file, response.Body); errorValue != nil {
		file.Close()
		return "", errorValue
	}
	file.Close()
	checksum, errorValue := checksumOf(cachedPath)
	if errorValue != nil {
		return "", errorValue
	}
	if checksum != download.SHA256 {
		os.Remove(cachedPath)
		return "", fmt.Errorf(
			"%s %s from %s hashes to %s and the pin says %s",
			download.ProgramName, download.Version, download.URL, checksum, download.SHA256)
	}
	return cachedPath, nil
}

func checksumOf(path string) (string, error) {
	file, errorValue := os.Open(path)
	if errorValue != nil {
		return "", errorValue
	}
	defer file.Close()
	digest := sha256.New()
	if _, errorValue := io.Copy(digest, file); errorValue != nil {
		return "", errorValue
	}
	return hex.EncodeToString(digest.Sum(nil)), nil
}

// Upstream decides what kind of archive it publishes, and the file name is where it
// says so: moli, versitygw and uv ship gzipped tarballs and bun ships a zip.
func extractProgram(archivePath string, wantedPath string, outputPath string) (string, error) {
	switch {
	case strings.HasSuffix(archivePath, ".tar.gz"):
		return extractFromGzippedTar(archivePath, wantedPath, outputPath)
	case strings.HasSuffix(archivePath, ".zip"):
		return extractPinnedFromZip(archivePath, wantedPath, outputPath)
	}
	return "", fmt.Errorf("%s is an archive kind this package does not know how to open", archivePath)
}

// The zip reader this shares with binary_download.go matches on an entry's own name
// rather than its path, which is exact here because the archive's bytes were verified
// against the pin before this opened it.
func extractPinnedFromZip(archivePath string, wantedPath string, outputPath string) (string, error) {
	archive, errorValue := os.Open(archivePath)
	if errorValue != nil {
		return "", errorValue
	}
	defer archive.Close()
	held, errorValue := archive.Stat()
	if errorValue != nil {
		return "", errorValue
	}
	if errorValue := extractFromZip(archive, held.Size(), outputPath, filepath.Base(wantedPath)); errorValue != nil {
		return "", errorValue
	}
	return outputPath, nil
}

func copyProgram(held io.Reader, outputPath string) (string, error) {
	return copyProgramWithMode(held, outputPath, 0o755)
}

func copyProgramWithMode(held io.Reader, outputPath string, mode os.FileMode) (string, error) {
	extracted, errorValue := os.OpenFile(outputPath, os.O_WRONLY|os.O_CREATE|os.O_TRUNC, mode)
	if errorValue != nil {
		return "", errorValue
	}
	defer extracted.Close()
	if _, errorValue := io.Copy(extracted, held); errorValue != nil {
		return "", errorValue
	}
	return outputPath, nil
}

func extractFromGzippedTar(archivePath string, wantedPath string, outputPath string) (string, error) {
	file, errorValue := os.Open(archivePath)
	if errorValue != nil {
		return "", errorValue
	}
	defer file.Close()
	decompressed, errorValue := gzip.NewReader(file)
	if errorValue != nil {
		return "", errorValue
	}
	defer decompressed.Close()
	archive := tar.NewReader(decompressed)
	for {
		header, errorValue := archive.Next()
		if errorValue == io.EOF {
			return "", fmt.Errorf("%s holds no %s", archivePath, wantedPath)
		}
		if errorValue != nil {
			return "", errorValue
		}
		if filepath.Clean(header.Name) != wantedPath {
			continue
		}
		return copyProgram(archive, outputPath)
	}
}

func extractDirectoryFromGzippedTar(archivePath string, directoryInsideArchive string, destinationPath string) error {
	file, errorValue := os.Open(archivePath)
	if errorValue != nil {
		return errorValue
	}
	defer file.Close()
	decompressed, errorValue := gzip.NewReader(file)
	if errorValue != nil {
		return errorValue
	}
	defer decompressed.Close()
	archive := tar.NewReader(decompressed)
	extractedCount := 0
	for {
		header, errorValue := archive.Next()
		if errorValue == io.EOF {
			break
		}
		if errorValue != nil {
			return errorValue
		}
		relativePath, isInside := strings.CutPrefix(filepath.Clean(header.Name), directoryInsideArchive+string(filepath.Separator))
		if !isInside {
			continue
		}
		if errorValue := extractArchiveEntry(archive, header, filepath.Join(destinationPath, relativePath), relativePath); errorValue != nil {
			return errorValue
		}
		extractedCount++
	}
	if extractedCount == 0 {
		return fmt.Errorf("%s holds no %s directory", archivePath, directoryInsideArchive)
	}
	return nil
}

func extractArchiveEntry(archive *tar.Reader, header *tar.Header, outputPath string, relativePath string) error {
	if !filepath.IsLocal(relativePath) {
		return fmt.Errorf("%s names %s, which leaves the directory it is extracted into", header.Name, relativePath)
	}
	if errorValue := os.MkdirAll(filepath.Dir(outputPath), 0o755); errorValue != nil {
		return errorValue
	}
	switch header.Typeflag {
	case tar.TypeDir:
		return os.MkdirAll(outputPath, 0o755)
	case tar.TypeSymlink:
		if !filepath.IsLocal(header.Linkname) {
			return fmt.Errorf("%s links to %s, which leaves the directory it is extracted into", header.Name, header.Linkname)
		}
		return os.Symlink(header.Linkname, outputPath)
	case tar.TypeReg:
		_, errorValue := copyProgramWithMode(archive, outputPath, header.FileInfo().Mode().Perm())
		return errorValue
	}
	return fmt.Errorf("%s is a kind of archive entry this package does not know how to extract", header.Name)
}

func writeRenderedFiles(stagingPath string) ([]packagedFile, error) {
	packaged := []packagedFile{}
	for _, unit := range blueclaw.CompanyPackageUnits() {
		unitPath := filepath.Join(stagingPath, unit.FileName())
		if errorValue := os.WriteFile(unitPath, []byte(unit.Contents), 0o644); errorValue != nil {
			return nil, errorValue
		}
		packaged = append(packaged, packagedFile{
			SourcePath:  unitPath,
			Destination: unit.InstalledPath(),
			Mode:        0o644,
		})
	}
	for _, timed := range blueclaw.CompanyPackageTimedUnitSets() {
		for _, unit := range []struct{ fileName, destination, contents string }{
			{timed.Service.FileName(), timed.Service.InstalledPath(), timed.Service.Contents},
			{timed.Timer.FileName(), timed.Timer.InstalledPath(), timed.Timer.Contents},
		} {
			unitPath := filepath.Join(stagingPath, unit.fileName)
			if errorValue := os.WriteFile(unitPath, []byte(unit.contents), 0o644); errorValue != nil {
				return nil, errorValue
			}
			packaged = append(packaged, packagedFile{SourcePath: unitPath, Destination: unit.destination, Mode: 0o644})
		}
	}
	preparePath := filepath.Join(stagingPath, "prepare-company-host")
	if errorValue := os.WriteFile(preparePath, []byte(blueclaw.CompanyHostPrepareScript()), 0o755); errorValue != nil {
		return nil, errorValue
	}
	packaged = append(packaged, packagedFile{
		SourcePath:  preparePath,
		Destination: packageLayout.PrepareScriptPath(),
		Mode:        0o755,
	})
	dataServicePath := filepath.Join(stagingPath, blueclaw.CompanyHostDataServiceProgramName)
	if errorValue := os.WriteFile(dataServicePath, []byte(blueclaw.CompanyHostDataServiceScript()), blueclaw.CompanyHostDataServiceMode); errorValue != nil {
		return nil, errorValue
	}
	packaged = append(packaged, packagedFile{
		SourcePath:  dataServicePath,
		Destination: packageLayout.DataServicePath(),
		Mode:        blueclaw.CompanyHostDataServiceMode,
	})
	for _, declaration := range []struct {
		name        string
		destination string
		contents    string
	}{
		{"declared-accounts", blueclaw.CompanyPackageSysusersPath, blueclaw.CompanyHostSysusersFile()},
		{"declared-directories", blueclaw.CompanyPackageTmpfilesPath, blueclaw.CompanyHostTmpfilesFile()},
		{"administrator-rules", blueclaw.CompanyPackagePolkitRulesPath, blueclaw.CompanyHostPolkitRules()},
	} {
		declarationPath := filepath.Join(stagingPath, declaration.name)
		if errorValue := os.WriteFile(declarationPath, []byte(declaration.contents), 0o644); errorValue != nil {
			return nil, errorValue
		}
		packaged = append(packaged, packagedFile{SourcePath: declarationPath, Destination: declaration.destination, Mode: 0o644})
	}
	settingsPath := filepath.Join(stagingPath, "company-host.env")
	if errorValue := os.WriteFile(settingsPath, []byte(blueclaw.CompanyHostSettingsFile()), 0o644); errorValue != nil {
		return nil, errorValue
	}
	packaged = append(packaged, packagedFile{
		SourcePath:      settingsPath,
		Destination:     blueclaw.CompanyHostSettingsPath,
		Mode:            0o644,
		IsConfiguration: true,
	})
	return packaged, nil
}

// carriedTrees are the files the package carries unchanged. A missing one is a
// refusal: a box whose skills directory is empty answers and does nothing.
func carriedTrees(repositoryRootPath string, stagingPath string) ([]packagedFile, error) {
	carried := []packagedFile{}
	for _, tree := range carriedTreeSources(packageLayout) {
		stagedPath := filepath.Join(stagingPath, "carried", filepath.Base(tree.Destination))
		if errorValue := copyTrackedTree(filepath.Join(repositoryRootPath, tree.SourcePath), stagedPath); errorValue != nil {
			return nil, fmt.Errorf("the package carries %s: %w", tree.Destination, errorValue)
		}
		tree.SourcePath = stagedPath
		carried = append(carried, tree)
	}
	for _, file := range carriedLibraryFiles(packageLayout) {
		file.SourcePath = filepath.Join(repositoryRootPath, file.SourcePath)
		if _, errorValue := os.Stat(file.SourcePath); errorValue != nil {
			return nil, fmt.Errorf("the package carries %s and it is not at %s: %w", file.Destination, file.SourcePath, errorValue)
		}
		carried = append(carried, file)
	}
	return carried, nil
}

func carriedTreeSources(layout blueclaw.CompanyHostLayout) []packagedFile {
	return []packagedFile{
		{SourcePath: ".dependency/internkim-plugin/skills", Destination: layout.SkillsPath(), Mode: 0o755, IsDirectoryTree: true},
		{SourcePath: blueclaw.BlueclawSubmodulePath + "/migrations", Destination: layout.MigrationPath, Mode: 0o755, IsDirectoryTree: true},
	}
}

const agentProfilePictureSourcePath = "assets/internkim.square.png"

func carriedLibraryFiles(layout blueclaw.CompanyHostLayout) []packagedFile {
	return []packagedFile{
		{SourcePath: "host/runtime.template.json", Destination: layout.RuntimeTemplatePath(), Mode: 0o644},
		{SourcePath: documentConversionLockPath, Destination: layout.DocumentRequirementsPath(), Mode: 0o644},
		{SourcePath: agentProfilePictureSourcePath, Destination: layout.AgentProfilePicturePath(), Mode: 0o644},
	}
}

// shippedProgramNames is every program the package puts in /usr/bin, derived from
// the same declarations buildPackagedPrograms builds from, so a unit that starts a
// program nothing produces is a test failure rather than a box that does not come up.
func shippedProgramNames(architecture string) ([]string, error) {
	names := []string{blueclaw.RenderCompanyRuntimeName, blueclaw.BuzzRelayName, blueclaw.BuzzAdminName}
	for _, program := range packagedGoPrograms() {
		if program.Destination != "" {
			continue
		}
		names = append(names, program.Name)
	}
	for _, program := range packagedBunPrograms() {
		names = append(names, program.Name)
	}
	downloads, errorValue := blueclaw.HostPayloadDownloads(architecture)
	if errorValue != nil {
		return nil, errorValue
	}
	for _, download := range downloads {
		names = append(names, download.ProgramName)
	}
	return names, nil
}
