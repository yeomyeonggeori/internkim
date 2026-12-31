package blueclaw

import (
	"fmt"
	"strings"
)

const (
	CompanyPackageSysusersPath    = "/usr/lib/sysusers.d/internkim.conf"
	CompanyPackageTmpfilesPath    = "/usr/lib/tmpfiles.d/internkim.conf"
	CompanyPackagePolkitRulesPath = "/usr/share/polkit-1/rules.d/50-internkim-administrators.rules"
	CompanyHostAdministratorGroup = "internkim-admin"

	companyHostNoLoginShell = "/usr/sbin/nologin"
)

var (
	gpuDeviceGroups   = []string{"video", "render"}
	accountsUsingAGPU = []string{EmbeddingUserName, SpeechUserName, WordsUserName}
)

// CompanyHostServiceAccount is one unprivileged account the bundle runs a
// service as. The relay has its own because it outlives the agent, the
// embedding server needs neither the agent's identity nor its files, and the
// database and the cache have theirs because each owns its data directory.
// HomePath is empty for an account with no home.
type CompanyHostServiceAccount struct {
	Name        string
	Description string
	HomePath    string
}

// CompanyHostServiceAccounts is every account, for sysusers on Linux and for
// the directory service on a Mac.
func CompanyHostServiceAccounts(layout CompanyHostLayout) []CompanyHostServiceAccount {
	return []CompanyHostServiceAccount{
		{BlueclawUser, "internkim agent", layout.AgentHomePath},
		{RelayUserName, "internkim relay", ""},
		{EmbeddingUserName, "internkim embedding server", ""},
		{HostAssetsUserName, "internkim host asset store", ""},
		{SpeechUserName, "internkim speech server", ""},
		{WordsUserName, "internkim words server", ""},
		{CompanyHostDatabaseUser, "internkim database", ""},
		{CompanyHostCacheUser, "internkim cache", ""},
	}
}

func CompanyHostSysusersFile() string {
	lines := []string{}
	for _, account := range CompanyHostServiceAccounts(LinuxCompanyHostLayout()) {
		homePath := account.HomePath
		if homePath == "" {
			homePath = "-"
		}
		lines = append(lines, fmt.Sprintf("u %s - %q %s %s", account.Name, account.Description, homePath, companyHostNoLoginShell))
	}
	lines = append(lines, fmt.Sprintf("g %s -", CompanyHostAdministratorGroup))
	for _, account := range accountsUsingAGPU {
		for _, group := range gpuDeviceGroups {
			lines = append(lines, fmt.Sprintf("m %s %s", account, group))
		}
	}
	return strings.Join(append(lines, ""), "\n")
}

func CompanyHostPolkitRules() string {
	unitNames := []string{}
	for _, unit := range CompanyPackageUnits() {
		unitNames = append(unitNames, fmt.Sprintf("%q", unit.FileName()))
	}
	return strings.Join([]string{
		"polkit.addRule(function (action, subject) {",
		"  var units = [" + strings.Join(unitNames, ", ") + "];",
		`  var verbs = ["start", "stop", "restart", "try-restart"];`,
		`  if (action.id === "org.freedesktop.systemd1.manage-units" &&`,
		fmt.Sprintf("      subject.isInGroup(%q) &&", CompanyHostAdministratorGroup),
		`      units.indexOf(action.lookup("unit")) >= 0 &&`,
		`      verbs.indexOf(action.lookup("verb")) >= 0) {`,
		"    return polkit.Result.YES;",
		"  }",
		"});",
		"",
	}, "\n")
}

func CompanyHostTmpfilesFile() string {
	lines := []string{fmt.Sprintf("d %s 0750 %s %s -", BlueclawHomePath, BlueclawUser, BlueclawUser)}
	for _, directory := range CompanyHostStateDirectories() {
		lines = append(lines, fmt.Sprintf("d %s %04o root root -", directory.Path, directory.Mode))
	}
	for _, directory := range LinuxCompanyHostLayout().ServiceOwnedDirectories() {
		lines = append(lines, fmt.Sprintf("d %s %04o %s %s -", directory.Path, directory.Mode, directory.Owner, directory.Owner))
	}
	return strings.Join(append(lines,
		fmt.Sprintf("d %s %04o root %s -", CompanyHostRosterPath, CompanyHostRosterDirectoryMode, BlueclawUser),
		fmt.Sprintf("d %s 0755 root root -", CompanyHostConfigurationRoot),
		fmt.Sprintf("z %s 4755 root root -", LinuxCompanyHostLayout().POSIXHelperPath()),
		"",
	), "\n")
}
