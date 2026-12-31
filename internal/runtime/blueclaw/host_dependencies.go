package blueclaw

import "strings"

// HostPart is who in the company host needs a dependency: the daemons, the
// bundled skills, the messenger, the cache or the database.
type HostPart string

const (
	HostPartAgent          HostPart = "agent"
	HostPartDocumentSkills HostPart = "documentSkills"
	HostPartMessenger      HostPart = "messenger"
	HostPartCache          HostPart = "cache"
	HostPartDatabase       HostPart = "database"
)

// The formula whose server a Mac runs as the host's own cache. The layout starts
// it from the formula's opt directory, which Homebrew repoints at the current
// keg on every upgrade, so a plist never names a version that an upgrade removes.
const HomebrewCacheFormula = "redis"

// HomebrewFormulaProgramDirectory is where a formula's programs are, linked or
// not: a keg-only formula puts nothing on the prefix's bin.
func HomebrewFormulaProgramDirectory(homebrewPrefix string, formula string) string {
	return strings.TrimRight(homebrewPrefix, "/") + "/opt/" + formula + "/bin"
}

// PackageManager is one of the tools that installs the host's dependencies on
// Linux. The value is the program that answers whether a machine has it.
type PackageManager string

const (
	PackageManagerApt    PackageManager = "apt-get"
	PackageManagerDnf    PackageManager = "dnf"
	PackageManagerPacman PackageManager = "pacman"
)

// InstallWords is what a person types to install packages with this manager,
// as words.
func (manager PackageManager) InstallWords() []string {
	switch manager {
	case PackageManagerDnf:
		return []string{"dnf", "install"}
	case PackageManagerPacman:
		return []string{"pacman", "-S", "--needed"}
	}
	return []string{"apt-get", "install"}
}

// PackageManagers is every manager the table names packages for, in the order
// install.sh looks for them.
func PackageManagers() []PackageManager {
	return []PackageManager{PackageManagerApt, PackageManagerDnf, PackageManagerPacman}
}

// HostGlibcMinimum is the oldest glibc the package runs on, and the one place
// the number is written. buzz-relay is built against it, and every package
// format states it as a dependency so an older machine is refused with the
// package manager's own message.
const HostGlibcMinimum = "2.35"

// HostDependency is one thing the company host needs and does not build. A
// dependency is not one string: Debian and Homebrew disagree on the name, some
// of it is programs the host calls rather than packages it installs, one of it
// is a font file nothing puts on PATH, and some of them no distribution
// carries at all.
type HostDependency struct {
	DebianPackage string
	// DebianAlternatives are other apt names that satisfy the dependency, in
	// the order apt should try them after DebianPackage.
	DebianAlternatives []string
	// The other managers' names. Several names are alternatives, tried in
	// order; pacman has no syntax for them and names one.
	DnfPackages    []string
	PacmanPackages []string
	// WhatBringsItInstead is for a manager that installs this without being
	// told to: Arch's libheif depends on libde265. A
	// manager with neither a name nor an entry here is a hole, and a test fails
	// on it.
	WhatBringsItInstead map[PackageManager]string
	// WhatThePackageCarriesInstead is for a dependency the native packages
	// do not ask the distribution for because the package brings its own.
	WhatThePackageCarriesInstead string
	HomebrewFormula              string
	ArrivesAsPayload             bool
	ProgramsTheHostRuns          []string
	// ProgramsOnlyALinuxHostRuns are programs a Mac has no counterpart of, so
	// the Mac preflight does not look for them.
	ProgramsOnlyALinuxHostRuns []string
	// OneOfThesePrograms is for a dependency any one of several programs
	// satisfies, such as the cache's server, which is valkey-server on some
	// distributions and redis-server on others.
	OneOfThesePrograms []string
	ReadableFilePath   string
	// MacFilePathCandidates are where this dependency is on a Mac when it is
	// neither on PATH nor where Debian puts it: an application bundle, a font
	// the system ships. Any one of them satisfies the dependency, and a machine
	// with none of them is missing it.
	MacFilePathCandidates []string
	// WhatAnswersItOnAMac is for a dependency that needs neither a formula, a
	// cask nor a path because the Mac already has it. It is a sentence rather
	// than a flag so that "macOS ships this" and "nobody has looked" cannot be
	// the same empty field.
	WhatAnswersItOnAMac string
	NeededBy            []HostPart
}

// HostReadableFile is a path whose absence the host reports by name, because
// nothing on PATH answers for it.
type HostReadableFile struct {
	Path          string
	DebianPackage string
}

const (
	RunuserProgramName   = "runuser"
	SystemctlProgramName = "systemctl"
	EnvProgramName       = "env"
	ChownProgramName     = "chown"
	ShellProgramName     = "sh"
	PasswdProgramName    = "passwd"
	ChpasswdProgramName  = "chpasswd"
	CurlProgramName      = "curl"
)

// HostProgramsTheLinuxHostExecutes is every program the Linux host starts by
// name, apart from the ones the package carries. Each call site names its
// program through one of these constants, and a test holds this list to the
// rows below, so a program the host starts cannot be one no package asked for.
func HostProgramsTheLinuxHostExecutes() []string {
	return []string{
		RunuserProgramName,
		SystemctlProgramName,
		EnvProgramName,
		ChownProgramName,
		ShellProgramName,
		PasswdProgramName,
		ChpasswdProgramName,
		CurlProgramName,
	}
}

var hostDependencies = []HostDependency{
	{
		DebianPackage:      "redis-server",
		DebianAlternatives: []string{"valkey-server"},
		DnfPackages:        []string{"valkey", "redis"},
		PacmanPackages:     []string{"valkey"},
		HomebrewFormula:    HomebrewCacheFormula,
		OneOfThesePrograms: []string{"valkey-server", "redis-server"},
		NeededBy:           []HostPart{HostPartCache},
	},
	{
		DebianPackage:       "git",
		DnfPackages:         []string{"git"},
		PacmanPackages:      []string{"git"},
		HomebrewFormula:     "git",
		ProgramsTheHostRuns: []string{"git"},
		NeededBy:            []HostPart{HostPartMessenger},
	},
	{
		DebianPackage:       "ffmpeg",
		DnfPackages:         []string{"ffmpeg", "ffmpeg-free"},
		PacmanPackages:      []string{"ffmpeg"},
		HomebrewFormula:     "ffmpeg",
		ProgramsTheHostRuns: []string{"ffmpeg"},
		NeededBy:            []HostPart{HostPartMessenger},
	},
	{
		DebianPackage:       "libheif-examples",
		DnfPackages:         []string{"libheif-tools"},
		PacmanPackages:      []string{"libheif"},
		HomebrewFormula:     "libheif",
		ProgramsTheHostRuns: []string{"heif-convert"},
		NeededBy:            []HostPart{HostPartMessenger},
	},
	{
		DebianPackage:      "libheif-plugin-libde265",
		DebianAlternatives: []string{"libheif1"},
		DnfPackages:        []string{"libheif-freeworld", "libheif-tools"},
		WhatBringsItInstead: map[PackageManager]string{
			PackageManagerPacman: "Arch's libheif depends on libde265",
		},
		WhatAnswersItOnAMac: "Homebrew's libheif depends on libde265",
		NeededBy:            []HostPart{HostPartMessenger},
	},
	{
		DebianPackage:   "openssl",
		DnfPackages:     []string{"openssl"},
		PacmanPackages:  []string{"openssl"},
		HomebrewFormula: "openssl@3",
		NeededBy:        []HostPart{HostPartMessenger, HostPartDatabase},
	},
	{
		DebianPackage:       "ca-certificates",
		DnfPackages:         []string{"ca-certificates"},
		PacmanPackages:      []string{"ca-certificates"},
		WhatAnswersItOnAMac: "macOS keeps the trust store in the system keychain",
		NeededBy:            []HostPart{HostPartAgent, HostPartMessenger},
	},
	{
		DebianPackage:       "curl",
		DnfPackages:         []string{"curl"},
		PacmanPackages:      []string{"curl"},
		WhatAnswersItOnAMac: "macOS ships curl",
		ProgramsTheHostRuns: []string{CurlProgramName},
		NeededBy:            []HostPart{HostPartAgent, HostPartMessenger},
	},
	{
		DebianPackage:       "jq",
		DnfPackages:         []string{"jq"},
		PacmanPackages:      []string{"jq"},
		HomebrewFormula:     "jq",
		ProgramsTheHostRuns: []string{"jq"},
		NeededBy:            []HostPart{HostPartAgent},
	},
	{
		DebianPackage:              "util-linux",
		DnfPackages:                []string{"util-linux"},
		PacmanPackages:             []string{"util-linux"},
		ProgramsOnlyALinuxHostRuns: []string{RunuserProgramName},
		WhatAnswersItOnAMac:        "a Mac has no runuser, and the host becomes another account there with sudo",
		NeededBy:                   []HostPart{HostPartDatabase},
	},
	{
		DebianPackage:              "systemd",
		DnfPackages:                []string{"systemd"},
		PacmanPackages:             []string{"systemd"},
		ProgramsOnlyALinuxHostRuns: []string{SystemctlProgramName},
		WhatAnswersItOnAMac:        "a Mac supervises the host with launchd",
		NeededBy:                   []HostPart{HostPartAgent, HostPartDatabase},
	},
	{
		DebianPackage:       "coreutils",
		DnfPackages:         []string{"coreutils"},
		PacmanPackages:      []string{"coreutils"},
		ProgramsTheHostRuns: []string{EnvProgramName, ChownProgramName},
		WhatAnswersItOnAMac: "macOS ships env and chown",
		NeededBy:            []HostPart{HostPartAgent, HostPartDatabase, HostPartDocumentSkills},
	},
	{
		DebianPackage:       "dash",
		DnfPackages:         []string{"bash"},
		PacmanPackages:      []string{"bash"},
		ProgramsTheHostRuns: []string{ShellProgramName},
		WhatAnswersItOnAMac: "macOS ships sh",
		NeededBy:            []HostPart{HostPartDatabase},
	},
	{
		DebianPackage:              "passwd",
		DnfPackages:                []string{"passwd"},
		PacmanPackages:             []string{"shadow"},
		ProgramsOnlyALinuxHostRuns: []string{PasswdProgramName},
		WhatAnswersItOnAMac:        "a Mac keeps the administrator's password in its directory service",
		NeededBy:                   []HostPart{HostPartAgent},
	},
	{
		DebianPackage:              "passwd",
		DnfPackages:                []string{"shadow-utils"},
		PacmanPackages:             []string{"shadow"},
		ProgramsOnlyALinuxHostRuns: []string{ChpasswdProgramName},
		WhatAnswersItOnAMac:        "a Mac keeps the administrator's password in its directory service",
		NeededBy:                   []HostPart{HostPartAgent},
	},
	{
		DebianPackage:                "python3",
		ProgramsTheHostRuns:          []string{"python3"},
		WhatThePackageCarriesInstead: "CPython " + HostPythonVersion + ", which the install step puts first on every service's PATH",
		WhatAnswersItOnAMac:          "the formula's post_install installs the same CPython",
		NeededBy:                     []HostPart{HostPartDocumentSkills},
	},
	{
		DebianPackage:   "libfontconfig1",
		DnfPackages:     []string{"fontconfig"},
		PacmanPackages:  []string{"fontconfig"},
		HomebrewFormula: "fontconfig",
		NeededBy:        []HostPart{HostPartDocumentSkills},
	},
	{
		DebianPackage:                "fonts-nanum",
		ReadableFilePath:             "/usr/share/fonts/truetype/nanum/NanumGothic.ttf",
		WhatThePackageCarriesInstead: "NanumGothic, under its own license, in a directory fontconfig scans",
		// Every Mac ships a Hangul face, and the skills that embed one already
		// accept it: the office skill's Hangul font list names AppleSDGothicNeo.
		// So the cask is a nicety on macOS
		// rather than a dependency, and the formula neither names it nor
		// recommends it.
		MacFilePathCandidates: []string{"/System/Library/Fonts/AppleSDGothicNeo.ttc"},
		NeededBy:              []HostPart{HostPartDocumentSkills},
	},
	{
		ArrivesAsPayload:    true,
		WhatAnswersItOnAMac: "the package carries it",
		ProgramsTheHostRuns: []string{BunProgramName},
		NeededBy:            []HostPart{HostPartAgent, HostPartDocumentSkills},
	},
	{
		ArrivesAsPayload:    true,
		WhatAnswersItOnAMac: "the package carries it",
		ProgramsTheHostRuns: []string{PackageResolverName},
		NeededBy:            []HostPart{HostPartDocumentSkills},
	},
	{
		ArrivesAsPayload:    true,
		WhatAnswersItOnAMac: "the package carries it",
		ProgramsTheHostRuns: []string{DeviceBrowserName},
		NeededBy:            []HostPart{HostPartAgent},
	},
	{
		ArrivesAsPayload:    true,
		WhatAnswersItOnAMac: "the package carries it",
		ProgramsTheHostRuns: []string{AgentBrowserName},
		NeededBy:            []HostPart{HostPartAgent},
	},
	{
		ArrivesAsPayload:    true,
		WhatAnswersItOnAMac: "the package carries it",
		ProgramsTheHostRuns: []string{BuzzMediaProgramName},
		NeededBy:            []HostPart{HostPartMessenger},
	},
	{
		ArrivesAsPayload:    true,
		WhatAnswersItOnAMac: "the package carries it",
		ProgramsTheHostRuns: []string{EmbeddingRuntimeName},
		NeededBy:            []HostPart{HostPartAgent},
	},
	{
		ArrivesAsPayload:    true,
		WhatAnswersItOnAMac: "the package carries it",
		ProgramsTheHostRuns: []string{SpeechServerProgramName},
		NeededBy:            []HostPart{HostPartAgent},
	},
	{
		ArrivesAsPayload:    true,
		WhatAnswersItOnAMac: "the package carries it",
		ProgramsTheHostRuns: []string{DatabaseServerProgramName},
		NeededBy:            []HostPart{HostPartDatabase},
	},
}

// HostDependencies is the company host's dependency list, and the only one.
func HostDependencies() []HostDependency {
	return append([]HostDependency(nil), hostDependencies...)
}

func (dependency HostDependency) neededByAnyOf(parts []HostPart) bool {
	for _, wanted := range parts {
		for _, declared := range dependency.NeededBy {
			if declared == wanted {
				return true
			}
		}
	}
	return false
}

func (dependency HostDependency) isInstalledByAPackageManager() bool {
	return dependency.DebianPackage != "" && !dependency.ArrivesAsPayload
}

// PackagesFor is every name the manager accepts for this dependency, in the
// order it should try them. It is empty when the manager needs to be told
// nothing, which IsNamedIn separates from a hole in the table.
func (dependency HostDependency) PackagesFor(manager PackageManager) []string {
	switch manager {
	case PackageManagerApt:
		return append([]string{dependency.DebianPackage}, dependency.DebianAlternatives...)
	case PackageManagerDnf:
		return dependency.DnfPackages
	case PackageManagerPacman:
		return dependency.PacmanPackages
	}
	return nil
}

// IsNamedIn is whether a native package's dependency list names this
// dependency for the manager. What the package carries and what another row
// already pulls in are left out: a name in the list is something every
// distribution has to spell the same way and keep patched.
func (dependency HostDependency) IsNamedIn(manager PackageManager) bool {
	if !dependency.isInstalledByAPackageManager() {
		return false
	}
	if dependency.WhatThePackageCarriesInstead != "" {
		return false
	}
	return dependency.WhatBringsItInstead[manager] == ""
}

// HostPackageDependsFor is the whole host as one manager's dependency list.
// A glibc floor comes first: it is what refuses a machine the binaries cannot
// run on before any of the names are tried.
func HostPackageDependsFor(manager PackageManager) []string {
	depends := []string{glibcDependencyFor(manager)}
	for _, dependency := range hostDependencies {
		if !dependency.IsNamedIn(manager) {
			continue
		}
		depends = appendOnce(depends, dependencyExpression(manager, dependency.PackagesFor(manager)))
	}
	return depends
}

func glibcDependencyFor(manager PackageManager) string {
	switch manager {
	case PackageManagerApt:
		return "libc6 (>= " + HostGlibcMinimum + ")"
	case PackageManagerPacman:
		return "glibc>=" + HostGlibcMinimum
	}
	return "glibc >= " + HostGlibcMinimum
}

// dependencyExpression is alternatives in the manager's own syntax. pacman has
// none, and a table row that gives it several is a test failure rather than a
// silent first choice.
func dependencyExpression(manager PackageManager, names []string) string {
	if len(names) == 1 {
		return names[0]
	}
	if manager == PackageManagerApt {
		return strings.Join(names, " | ")
	}
	return "(" + strings.Join(names, " or ") + ")"
}

func appendOnce(values []string, value string) []string {
	for _, existing := range values {
		if existing == value {
			return values
		}
	}
	return append(values, value)
}

// HostPackagesToInstallFor is what a person types after `install` to get what
// the host needs on this manager: the first name of each alternative, for the
// rows the package would not bring on its own.
func HostPackagesToInstallFor(manager PackageManager, dependency HostDependency) []string {
	if !dependency.IsNamedIn(manager) {
		return nil
	}
	return dependency.PackagesFor(manager)[:1]
}

// HostHomebrewDependencies is every `depends_on` line of the formula, and only
// those. It is a shorter list than Debian's because macOS supplies curl and the
// CA bundle itself; none of it means the Mac needs less.
func HostHomebrewDependencies() []string {
	formulas := []string{}
	named := map[string]bool{}
	for _, dependency := range hostDependencies {
		if dependency.HomebrewFormula == "" || named[dependency.HomebrewFormula] {
			continue
		}
		named[dependency.HomebrewFormula] = true
		formulas = append(formulas, dependency.HomebrewFormula)
	}
	return formulas
}

// HostProgramsThatArriveAsPayload names every program the package carries because no
// package manager has one. host_payload_downloads.go pins each of them, and
// TestThePinsCoverExactlyThePayloadProgramsDeclared reads both lists so that a program
// added here and nowhere else fails at build time rather than at a person's install.
func HostProgramsThatArriveAsPayload() []string {
	names := []string{}
	for _, dependency := range hostDependencies {
		if !dependency.ArrivesAsPayload {
			continue
		}
		names = append(names, dependency.ProgramsTheHostRuns...)
	}
	return names
}

// HostProgramsThePackageShips are the company host's own binaries, which
// `internkim install` looks for beside everything it did not build.
func HostProgramsThePackageShips() []string {
	return []string{
		CapabilitydName,
		EmbeddingServerProgramName,
		WordsServerProgramName,
		AdmindName,
		MaildName,
		BlueclawName,
		ChatdName,
		RelayName,
		RenderCompanyRuntimeName,
	}
}

// HostFilesTheBundledSkillsRead are the paths those skills open directly, whose
// absence produces a plausible file rather than an error.
func HostFilesTheBundledSkillsRead() []HostReadableFile {
	files := []HostReadableFile{}
	for _, dependency := range hostDependencies {
		if dependency.ReadableFilePath == "" || !dependency.neededByAnyOf([]HostPart{HostPartDocumentSkills}) {
			continue
		}
		files = append(files, HostReadableFile{
			Path:          dependency.ReadableFilePath,
			DebianPackage: dependency.DebianPackage,
		})
	}
	return files
}
