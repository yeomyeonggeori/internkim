package blueclaw

import (
	"fmt"
	"path"
	"slices"
	"sort"
	"strings"
)

// The programs the company host runs that are packaged by nobody: the browsers the
// skills drive, the S3 gateway the messenger stores attachments through, the
// toolchains the agent and the document skills shell out to, and the llama.cpp server
// that embeds every memory and skill. They arrive as pinned downloads or are built
// from source (HostProgramsBuiltFromSource), and this is
// where the pins live, with the embedding model's weights beside them. Which programs
// is not decided here: host_dependencies.go declares them ArrivesAsPayload and
// TestThePinsCoverExactlyThePayloadProgramsDeclared holds this table to that list in
// both directions, because a program declared and not pinned ships a package
// `internkim install` refuses at its first check.
//
// `tools/verify-vendored-downloads` reads this file for the URLs it probes, so a
// release whose upstream has withdrawn a file is found before a box is.
type HostPayloadDownload struct {
	ProgramName string
	Version     string
	URL         string
	SHA256      string
	// PathInsideArchive is empty when the download is the program itself.
	PathInsideArchive      string
	DirectoryInsideArchive string
}

const (
	deviceBrowserVersion = "1.1.31"
	agentBrowserVersion  = "0.45.0"
	bunVersion           = "1.4.5"
	uvVersion            = "0.13.14"
	llamaCppVersion      = "b11476"
	audioCppVersion      = "0.9.8"
)

const (
	embeddingModelRepository = "ggml-org/embeddinggemma-2-GGUF"
	embeddingModelRevision   = "bfcd298762cc34d0357ece5ebdd31791a3a374d8"
	embeddingModelFileName   = "embeddinggemma-2-Q8_0.gguf"
	embeddingModelSHA256     = "2188ac1deca4b77dffefd603c2776a9d76d9d74ec01841392982ebb840b09135"
)

// The machines this release pins a binary for. A target names the operating
// system as well as the architecture, because most of these programs publish
// a differently named asset per platform and one of them capitalises it
// differently too.
const (
	HostPayloadLinuxArm64  = "linux-arm64"
	HostPayloadLinuxAmd64  = "linux-amd64"
	HostPayloadDarwinArm64 = "darwin-arm64"
)

// hostPayloadTargetByDebianArchitecture maps what dpkg calls an architecture to
// the target that carries its pins. The .deb is built per Debian architecture
// and there is no Debian package for a Mac, so this covers the Linux ones alone.
var hostPayloadTargetByDebianArchitecture = map[string]string{
	"arm64": HostPayloadLinuxArm64,
	"amd64": HostPayloadLinuxAmd64,
}

// hostPayloadMachineByTarget maps a target to what `uname -m` calls it on the
// board the device's provisioning step asks.
var hostPayloadMachineByTarget = map[string]string{
	HostPayloadLinuxArm64: "aarch64",
	HostPayloadLinuxAmd64: "x86_64",
}

var hostPayloadDownloadsByTarget = map[string][]HostPayloadDownload{
	HostPayloadLinuxArm64: {
		deviceBrowserPayload("aarch64-unknown-linux-gnu", "a836509e9428ea9d77bb3b384ccb28b507e9abdac70e29272432fe3f7b25315c"),
		agentBrowserPayload("agent-browser-linux-arm64", "dcdab91ae7ce8ee3bd6a189e3e5ce41b8f713e4b07c25cb18506b984960cd224"),
		mediaServerPayload("Linux", "arm64", "3d7f2cf798db0d50029af945a713cf0377b67a50d314b0ad3f4b0fe47970d7b6"),
		bunPayload("linux-aarch64", "18656a3bf0ea5641f5796ae4213b75255579a70a0fded2f337933785568cdf84"),
		packageResolverPayload("aarch64-unknown-linux-gnu", "491d65a789c851fd4c05d7bcd053086bcfd0c949f4bacf80dff267da2d2b16bc"),
	},
	HostPayloadLinuxAmd64: {
		deviceBrowserPayload("x86_64-unknown-linux-gnu", "53fdb093864b67a645225cedf95f91ffd0243b000984ab80a48ddbdb43828f8b"),
		agentBrowserPayload("agent-browser-linux-x64", "5eff2baaabb337ec728e4571ccfb228ad1fb6babce529fcaf7a6062fcdec6087"),
		mediaServerPayload("Linux", "x86_64", "15b44981a0e50e3c96eaa44c416b396a12122fe3f625e71f2db1c26cf36d508e"),
		bunPayload("linux-x64", "94559b3b528995a49452f9f2404cec74f2efd7d06e0a000a8cd214b02c3666eb"),
		packageResolverPayload("x86_64-unknown-linux-gnu", "7102a7a85acbd33cd847451ead0b1e955ce28029e17ddb6bcc2bbc35f8fa2595"),
	},
	HostPayloadDarwinArm64: {
		deviceBrowserPayload("aarch64-apple-darwin", "9d18693c14ca4c0eb0d154eeef1d0593f850e8dd18b25f9a058696cfaf1699bd"),
		agentBrowserPayload("agent-browser-darwin-arm64", "bdd665cddefcc61488e0ffe383d7aee33d47b7a6b5b36dc75ae10d1e827826f7"),
		mediaServerPayload("Darwin", "arm64", "82ac17ed41ab90feff4faf02c4e97ed9ef6bbfa5f20575171376deb54b40f6b3"),
		bunPayload("darwin-aarch64", "b5d6bc2e13caf14e57c89661e89efd073ff16165b41bfe43882616410609cd10"),
		packageResolverPayload("aarch64-apple-darwin", "698daab0890891db80485b6f400c1952b322c651f0a2a0213ce933da91e6a368"),
		embeddingServerPayload("macos-arm64", "577634a1b8a59e8dabe02ba10de1e610be0574dfaf1cf3020e6dd42853ed877e"),
		speechServerPayload("macos-arm64-metal", "1382a6e0f0127e252b6fd2a9ceb1c7456d631b302b2c99ce7e1ef4183bb4b371"),
	},
}

func deviceBrowserPayload(targetTriple string, checksum string) HostPayloadDownload {
	return HostPayloadDownload{
		ProgramName:       DeviceBrowserName,
		Version:           deviceBrowserVersion,
		URL:               "https://github.com/lexmount/moli/releases/download/v" + deviceBrowserVersion + "/moli-" + targetTriple + ".tar.gz",
		SHA256:            checksum,
		PathInsideArchive: "moli-v" + deviceBrowserVersion + "-" + targetTriple + "/moli",
	}
}

func agentBrowserPayload(assetName string, checksum string) HostPayloadDownload {
	return HostPayloadDownload{
		ProgramName: AgentBrowserName,
		Version:     agentBrowserVersion,
		URL:         "https://github.com/vercel-labs/agent-browser/releases/download/v" + agentBrowserVersion + "/" + assetName,
		SHA256:      checksum,
	}
}

func mediaServerPayload(operatingSystem string, releaseTarget string, checksum string) HostPayloadDownload {
	assetName := fmt.Sprintf("versitygw_v%s_%s_%s.tar.gz", BuzzMediaVersion, operatingSystem, releaseTarget)
	return HostPayloadDownload{
		ProgramName:       BuzzMediaProgramName,
		Version:           BuzzMediaVersion,
		URL:               "https://github.com/versity/versitygw/releases/download/v" + BuzzMediaVersion + "/" + assetName,
		SHA256:            checksum,
		PathInsideArchive: strings.TrimSuffix(assetName, ".tar.gz") + "/" + BuzzMediaProgramName,
	}
}

// bun publishes a zip rather than a tarball, which is the only reason anything that
// opens these archives has to ask what kind it is holding.
func bunPayload(platformName string, checksum string) HostPayloadDownload {
	assetName := "bun-" + platformName + ".zip"
	return HostPayloadDownload{
		ProgramName:       BunProgramName,
		Version:           bunVersion,
		URL:               "https://github.com/oven-sh/bun/releases/download/bun-v" + bunVersion + "/" + assetName,
		SHA256:            checksum,
		PathInsideArchive: strings.TrimSuffix(assetName, ".zip") + "/" + BunProgramName,
	}
}

// uv's tarball carries uvx beside uv; the package installs the one the skills run.
func packageResolverPayload(targetTriple string, checksum string) HostPayloadDownload {
	return HostPayloadDownload{
		ProgramName:       PackageResolverName,
		Version:           uvVersion,
		URL:               "https://github.com/astral-sh/uv/releases/download/" + uvVersion + "/uv-" + targetTriple + ".tar.gz",
		SHA256:            checksum,
		PathInsideArchive: "uv-" + targetTriple + "/" + PackageResolverName,
	}
}

func embeddingServerPayload(assetTarget string, checksum string) HostPayloadDownload {
	return HostPayloadDownload{
		ProgramName:            EmbeddingServerProgramName,
		Version:                llamaCppVersion,
		URL:                    "https://github.com/ggml-org/llama.cpp/releases/download/" + llamaCppVersion + "/llama-" + llamaCppVersion + "-bin-" + assetTarget + ".tar.gz",
		SHA256:                 checksum,
		DirectoryInsideArchive: "llama-" + llamaCppVersion,
	}
}

func speechServerPayload(assetTarget string, checksum string) HostPayloadDownload {
	return HostPayloadDownload{
		ProgramName:       SpeechServerProgramName,
		Version:           audioCppVersion,
		URL:               "https://github.com/0xShug0/audio.cpp/releases/download/v" + audioCppVersion + "/audio-v" + audioCppVersion + "-bin-" + assetTarget + ".tar.gz",
		SHA256:            checksum,
		PathInsideArchive: SpeechServerProgramName,
	}
}

func HostEmbeddingModelDownload() HostPayloadDownload {
	return HostPayloadDownload{
		ProgramName: embeddingModelFileName,
		Version:     embeddingModelRevision,
		URL:         "https://huggingface.co/" + embeddingModelRepository + "/resolve/" + embeddingModelRevision + "/" + embeddingModelFileName,
		SHA256:      embeddingModelSHA256,
	}
}

// HostBuiltProgram is a payload program the package carries as a directory its
// prepare script builds from source for each of Targets, instead of from a pin.
// The upstream Linux llama-server needs a newer glibc than HostGlibcMinimum.
type HostBuiltProgram struct {
	ProgramName       string
	PrepareScriptPath string
	ArtifactName      string
	TreeName          string
	Targets           []string
}

func HostProgramsBuiltFromSource() []HostBuiltProgram {
	return []HostBuiltProgram{
		{
			ProgramName:       EmbeddingServerProgramName,
			PrepareScriptPath: "tools/prepare-llama-server",
			ArtifactName:      "llama-server",
			TreeName:          embeddingServerTreeName,
			Targets:           []string{HostPayloadLinuxArm64, HostPayloadLinuxAmd64},
		},
		{
			ProgramName:       SpeechServerProgramName,
			PrepareScriptPath: "tools/prepare-audio-server",
			ArtifactName:      "audio-server",
			TreeName:          speechServerTreeName,
			Targets:           []string{HostPayloadLinuxArm64, HostPayloadLinuxAmd64},
		},
		{
			ProgramName:       DatabaseServerProgramName,
			PrepareScriptPath: "tools/prepare-postgresql",
			ArtifactName:      "postgresql",
			TreeName:          databaseTreeName,
			Targets:           []string{HostPayloadLinuxArm64, HostPayloadLinuxAmd64, HostPayloadDarwinArm64},
		},
	}
}

func (program HostBuiltProgram) IsBuiltFor(target string) bool {
	return slices.Contains(program.Targets, target)
}

func (program HostBuiltProgram) ArtifactPathFor(target string) string {
	return ".dependency/" + program.ArtifactName + "-" + target
}

func (program HostBuiltProgram) ArtifactTreePathFor(target string) string {
	return program.ArtifactPathFor(target) + "/" + program.TreeName
}

func (program HostBuiltProgram) TreePathIn(layout CompanyHostLayout) string {
	return layout.LibraryRoot + "/" + program.TreeName
}

func (program HostBuiltProgram) ProgramPathInsideTree() string {
	layout := LinuxCompanyHostLayout()
	return strings.TrimPrefix(layout.PayloadProgramPath(program.ProgramName), program.TreePathIn(layout)+"/")
}

// HostPayloadDownloads is what the host fetches for one Debian architecture. An
// architecture nobody publishes for is an error rather than an empty list, because a
// box that installed none of these answers and does nothing.
func HostPayloadDownloads(debianArchitecture string) ([]HostPayloadDownload, error) {
	target, errorValue := HostPayloadTargetForDebianArchitecture(debianArchitecture)
	if errorValue != nil {
		return nil, errorValue
	}
	return HostPayloadDownloadsForTarget(target)
}

// HostPayloadTargetForDebianArchitecture names the target whose pins a .deb of
// one architecture carries.
func HostPayloadTargetForDebianArchitecture(debianArchitecture string) (string, error) {
	target, isPublished := hostPayloadTargetByDebianArchitecture[debianArchitecture]
	if !isPublished {
		return "", fmt.Errorf(
			"no vendored binary is pinned for %s; the architectures are %v",
			debianArchitecture, hostPayloadDebianArchitectures())
	}
	return target, nil
}

// HostPayloadDownloadsForTarget is the same programs for a machine named by
// operating system as well as architecture, which is what the Homebrew release
// asks for: the Darwin assets are named differently from the Linux ones and one
// of them capitalises the platform.
func HostPayloadDownloadsForTarget(target string) ([]HostPayloadDownload, error) {
	downloads, isPublished := hostPayloadDownloadsByTarget[target]
	if !isPublished {
		return nil, fmt.Errorf(
			"no vendored binary is pinned for %s; the targets are %v", target, hostPayloadTargets())
	}
	return append([]HostPayloadDownload(nil), downloads...), nil
}

func hostPayloadTargets() []string {
	targets := []string{}
	for target := range hostPayloadDownloadsByTarget {
		targets = append(targets, target)
	}
	sort.Strings(targets)
	return targets
}

func hostPayloadDebianArchitectures() []string {
	architectures := []string{}
	for architecture := range hostPayloadTargetByDebianArchitecture {
		architectures = append(architectures, architecture)
	}
	sort.Strings(architectures)
	return architectures
}

// hostPayloadDownloadFor finds one program's pin by the name `uname -m` reports.
func hostPayloadDownloadFor(machine string, programName string) (HostPayloadDownload, bool) {
	for target, itsMachine := range hostPayloadMachineByTarget {
		if itsMachine != machine {
			continue
		}
		for _, download := range hostPayloadDownloadsByTarget[target] {
			if download.ProgramName == programName {
				return download, true
			}
		}
	}
	return HostPayloadDownload{}, false
}

// MediaServerRelease is one architecture's pinned versitygw tarball.
type MediaServerRelease struct {
	Machine   string
	AssetName string
	SHA256    string
	URL       string
	// PathInsideArchive is where the program sits in the tarball. versity nests it
	// under a directory named for the release, so an extraction that asks for a bare
	// `versitygw` fails with "Not found in archive" rather than installing anything.
	PathInsideArchive string
}

// BuzzMediaReleaseFor resolves what `uname -m` reports to the tarball this release
// installs. Missing means the board is an architecture versity does not publish, which
// the caller reports instead of installing nothing.
func BuzzMediaReleaseFor(machine string) (MediaServerRelease, bool) {
	download, isPublished := hostPayloadDownloadFor(machine, BuzzMediaProgramName)
	if !isPublished {
		return MediaServerRelease{}, false
	}
	return MediaServerRelease{
		Machine:           machine,
		AssetName:         path.Base(download.URL),
		SHA256:            download.SHA256,
		URL:               download.URL,
		PathInsideArchive: download.PathInsideArchive,
	}, true
}

// BuzzMediaPublishedMachines lists the architectures this release pins, for error
// messages that have to say what was expected.
func BuzzMediaPublishedMachines() []string {
	machines := []string{}
	for _, target := range hostPayloadTargets() {
		machine, isALinuxBoard := hostPayloadMachineByTarget[target]
		if !isALinuxBoard {
			continue
		}
		if _, isPublished := hostPayloadDownloadFor(machine, BuzzMediaProgramName); isPublished {
			machines = append(machines, machine)
		}
	}
	sort.Strings(machines)
	return machines
}
