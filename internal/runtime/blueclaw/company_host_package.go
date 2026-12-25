package blueclaw

import (
	"fmt"
	"slices"
	"strconv"
	"strings"

	browserruntime "github.com/yeomyeonggeori/internkim/internal/browser"
)

// The company host installed by a package manager is the relay, capabilityd, blueclaw,
// admind, maild and chatd, supervised by systemd. A package may not write /usr/local, so
// every path moves to /usr/bin. The relay unit is the one renderer with the binary path
// passed in, and every name, port and address below is the constant the rest of the
// bundle already uses.
const (
	CompanyPackageName        = "internkim"
	BoxServiceName            = "internkim-box"
	CompanyPackageMaintainer  = "internkim <support@intern.kim>"
	CompanyPackageVendor      = "yeomyeonggeori"
	CompanyPackageHomepage    = "https://intern.kim"
	CompanyPackageSection     = "admin"
	CompanyPackageBinaryRoot  = "/usr/bin"
	CompanyPackageLibraryRoot = "/opt/internkim"
	CompanyPackageHelperRoot  = "/usr/lib/internkim"
	CompanyPackageUnitRoot    = "/usr/lib/systemd/system"

	CompanyPackageDocumentFontPath        = "/usr/share/fonts/truetype/internkim/NanumGothic.ttf"
	CompanyPackageDocumentFontLicensePath = "/usr/share/fonts/truetype/internkim/NanumGothic-OFL.txt"
	CompanyPackageMigrationPath           = "/opt/blueclaw/migrations"

	// POSIXHelperProgramName is what lets the unprivileged agent act as the
	// person who asked, and it is the one setuid file the package ships. The FHS
	// keeps packages out of /usr/local, where the device path keeps it, so
	// the packaged host names its own path and the rendered runtime document
	// carries that name rather than the device's.
	POSIXHelperProgramName = "blueclaw-posix-helper"

	// The company directory is keyed by company id, and a unit rendered at package
	// build time cannot name an id nobody has chosen yet. `internkim install` points
	// this symlink at the company it prepared, and every unit reads through it.
	CompanyHostStateRoot                   = "/var/lib/internkim"
	CompanyHostBoxStatePath                = "/var/lib/internkim/box"
	CompanyHostBoxPairingPageListenAddress = ":18088"
	CompanyHostBoxResetRequestPath         = "/boot/firmware/internkim-reset"
	CompanyHostCompaniesRoot               = "/var/lib/internkim/companies"
	CompanyHostCurrentPath                 = "/var/lib/internkim/current"
	CompanyHostEnvironmentPath             = "/var/lib/internkim/current/host.env"
	CompanyHostSecretsRoot                 = "/var/lib/internkim/current/secrets"
	CompanyHostAgentKeyPath                = "/var/lib/internkim/current/secrets/agent-key"
	CompanyHostModelKeyPath                = "/var/lib/internkim/current/secrets/openrouter-key"
	CompanyHostAssertionKeyPath            = "/var/lib/internkim/current/secrets/blueclaw-assertion-key"
	CompanyHostServiceTokenPath            = "/var/lib/internkim/current/secrets/service-token"
	CompanyHostIdentitySeedPath            = "/var/lib/internkim/current/secrets/buzz-key-seed"
	CompanyHostBuzzDatabasePath            = "/var/lib/internkim/current/secrets/buzz-database.env"
	CompanyHostBuzzRelayKeyPath            = "/var/lib/internkim/current/secrets/buzz-relay.env"
	CompanyHostRelayMediaPath              = "/var/lib/internkim/current/secrets/buzz-media.env"
	CompanyHostMediaRootPath               = "/var/lib/internkim/media"
	CompanyHostMediaSecretPath             = "/var/lib/internkim/current/secrets/buzz-media-root.env"
	CompanyHostMediaBucketPath             = "/var/lib/internkim/media/" + BuzzMediaBucket
	CompanyHostChatdSecretPath             = "/var/lib/internkim/current/secrets/chatd.env"
	CompanyHostAccountLinksPath            = "/var/lib/internkim/buzz-account-links.json"
	CompanyHostChatdStatePath              = "/var/lib/internkim/chatd"
	CompanyHostWorkspacePath               = "/workspace"
	CompanyHostLogPath                     = "/var/log/internkim"
	CompanyHostDownloadCachePath           = "/var/cache/internkim"
	CompanyHostBrowserStatePath            = browserruntime.DeviceBrowsersStateDirectory
	CompanyHostRunPath                     = "/run/internkim"
	CompanyHostRosterPath                  = "/var/lib/internkim-roster"
	CompanyHostPluginCheckoutsPath         = "/var/lib/internkim-plugins"
	CompanyHostWorkQueuePath               = "/run/internkim/work-queue.json"

	CompanyHostConfigurationRoot = "/etc/internkim"

	CompanyHostBackupsPath          = "/var/lib/internkim-backups"
	CompanyHostBackupServiceName    = "internkim-backup"
	CompanyHostBackupsKeptSetting   = "BACKUPS_KEPT"
	CompanyHostBackupsKeptByDefault = "7"
	companyHostBackupRandomDelay    = "1h"
	companyHostBackupDocumentation  = "https://docs.intern.kim/running-the-host/"

	CompanyHostSnapshotServiceName    = "internkim-snapshot"
	CompanyHostSnapshotsKeptSetting   = "SNAPSHOTS_KEPT"
	CompanyHostSnapshotsKeptByDefault = "8"
	CompanyHostSnapshotEvery          = "*:0/15"
	companyHostSnapshotRandomDelay    = "2min"
	companyHostSnapshotDocumentation  = "https://docs.intern.kim/kim-mini/#more-than-one-box"

	// The state root has one mode and every writer takes it from here. It is
	// 0700 root:root because a company's identity on the plane and the seed that
	// signs a message under a person's own name sit under it, and because
	// nothing unprivileged has business inside: the one service that runs as an
	// ordinary account keeps its state in a sibling directory, which is what
	// CompanyHostRelayStateDirectoryName is for. The package creates it, the
	// prepare service re-creates it, and `internkim install` creates it on a box
	// that never saw a package; all three name this.
	CompanyHostStateRootMode = 0o700

	// The run directory is the agent's group's, and others may pass through it
	// without listing it, because the relay runs as its own account and has to
	// reach two sockets inside: admind's, which admind gives to the relay, and
	// blueclaw's, which sits in a directory of its own. Every entry keeps its own
	// mode, so passing through grants nothing a name inside does not, and the
	// prepare script runs under umask 077 so what it writes there grants others
	// nothing. The relay is never put in the blueclaw group, which reads the keys.
	CompanyHostRunPathMode = 0o771
	// The log directory is the agent's, which writes its own logs into it.
	CompanyHostLogDirectoryMode = 0o750
	// The ACP socket's directory is blueclaw's so blueclaw can create the socket,
	// and setgid with the relay's group so that socket is the relay's group's.
	CompanyHostACPSocketDirectoryMode = 0o2750
	CompanyHostRosterDirectoryMode    = 0o770

	// The one file an operator is expected to open. Every value in it is the
	// default the unit would use anyway, and it is the single place the object
	// store is named: BUZZ_S3_ENDPOINT, BUZZ_S3_BUCKET and BUZZ_S3_REGION point
	// the messenger's media at whatever serves S3 on this box. Keys stay out of
	// it, in the company directory, because a package manager keeps a conffile readable.
	CompanyHostSettingsPath = "/etc/internkim/company-host.env"

	// An operator's own runtime document or roster, placed here, wins over the
	// rendered template and the roster written before admind hands one over;
	// absent, nothing happens.
	CompanyHostRuntimeOverridePath = "/etc/internkim/runtime.json"
	CompanyHostPolicyOverridePath  = "/etc/internkim/policy.json"

	CompanyHostPrepareServiceName  = "internkim-prepare"
	CompanyHostMaildServiceName    = "internkim-maild"
	CompanyHostMaildListenAddress  = "127.0.0.1:18092"
	CompanyHostAdmindListenAddress = "127.0.0.1:18080"
	AdmindRosterReadinessPath      = "/admin/api/health/roster"
	CompanyHostChatdEndpoint       = "http://127.0.0.1:18090"
	CompanyHostRelayLocalURL       = "http://127.0.0.1:18091"
	CompanyHostArrivalsInboundURL  = CompanyHostRelayLocalURL + "/inbound"
	CompanyHostBrowserFirstPort    = 9230
	CompanyHostBrowserCapacity     = 4
)

// capabilityd answers model calls here and sends each one to whoever pays for
// it at that moment, so the agent's ladder names this address and never a payer.
const (
	CompanyHostModelRouteListenAddress = "127.0.0.1:18093"
	CompanyHostModelRouteURL           = "http://" + CompanyHostModelRouteListenAddress
)

const (
	CompanyHostExternalServerListenAddress = "127.0.0.1:18094"
	CompanyHostExternalServerPath          = "/external/"
	CompanyHostExternalServersURL          = "http://" + CompanyHostExternalServerListenAddress + CompanyHostExternalServerPath
)

// CompanyPackageUnit is one systemd unit the package installs.
type CompanyPackageUnit struct {
	Name                string
	Contents            string
	StartsOnlyWhenAsked bool
}

func (unit CompanyPackageUnit) FileName() string {
	return unit.Name + ".service"
}

func (unit CompanyPackageUnit) InstalledPath() string {
	return CompanyPackageUnitRoot + "/" + unit.FileName()
}

// CompanyPackageUnits is every unit the package installs, in start order. Each
// unit of the bundle carries ConditionPathExists over a file `internkim install`
// writes, so a box that has the package but not yet a company sits inactive
// rather than restarting into a failure it cannot explain.
func CompanyPackageUnits() []CompanyPackageUnit {
	layout := LinuxCompanyHostLayout()
	return append(CompanyHostSystemdUnits(layout), CompanyHostBoxSystemdUnits(layout)...)
}

// CompanyHostBoxSystemdUnits renders the box's own services for systemd.
func CompanyHostBoxSystemdUnits(layout CompanyHostLayout) []CompanyPackageUnit {
	units := []CompanyPackageUnit{}
	for _, service := range CompanyHostBoxServices(layout) {
		units = append(units, CompanyPackageUnit{
			Name:                service.Name,
			Contents:            systemdUnitFor(layout, service),
			StartsOnlyWhenAsked: service.StartsOnlyWhenAsked,
		})
	}
	return units
}

// CompanyHostSystemdUnits renders the bundle for systemd. What each unit runs comes
// from CompanyHostServices; what only systemd can say about it — the ordering, the
// condition, the Documentation link — is here, because launchd has no counterpart for
// any of it.
func CompanyHostSystemdUnits(layout CompanyHostLayout) []CompanyPackageUnit {
	units := CompanyHostDataServiceUnits(layout)
	for _, service := range CompanyHostServices(layout) {
		if service.Name == RelayServiceName {
			units = append(units, CompanyPackageUnit{
				Name:     service.Name,
				Contents: relayServiceUnit(service.CommandLine(), CompanyHostRelayStateDirectoryName, companyHostRelaySettings(layout)),
			})
			continue
		}
		units = append(units, CompanyPackageUnit{Name: service.Name, Contents: systemdUnitFor(layout, service)})
	}
	return units
}

// companyHostUnitOrdering is systemd's half of the bundle and systemd's alone.
// launchd.plist(5): "Unlike many bootstrapping daemons, launchd has no explicit
// dependency model. Interdependencies are expected to be solved through the use of
// IPC." So none of this crosses to the Mac, and what stands in its place there is the
// readiness polling internal/companyhost already does on both.
type companyHostUnitOrdering struct {
	SupplementaryGroups []string
	After               []string
	Before              []string
	Wants               []string
	Requires            []string
	BindsTo             []string
	OnFailure           []string
	DocumentationURL    string
}

const (
	companyHostDatabaseUnitName = CompanyHostDatabaseServiceName + ".service"
	companyHostCacheUnitName    = CompanyHostCacheServiceName + ".service"
)

func companyHostOrderingFor(serviceName string) companyHostUnitOrdering {
	switch serviceName {
	case BoxServiceName:
		return companyHostUnitOrdering{
			After:            []string{companyHostDatabaseUnitName, CompanyHostWALFollowServiceName + ".service", CompanyHostFileFollowServiceName + ".service"},
			DocumentationURL: "https://docs.intern.kim/kim-mini/",
		}
	case CompanyHostLiveDatabaseServiceName:
		return companyHostUnitOrdering{
			DocumentationURL: companyHostSnapshotDocumentation,
		}
	case CompanyHostTakeOverServiceName:
		return companyHostUnitOrdering{
			OnFailure:        []string{BoxServiceName + ".service"},
			DocumentationURL: companyHostSnapshotDocumentation,
		}
	case CompanyHostPrepareServiceName:
		return companyHostUnitOrdering{
			DocumentationURL: "https://docs.intern.kim/running-the-host/",
		}
	case CompanyHostWALFollowServiceName, CompanyHostFileFollowServiceName:
		return companyHostUnitOrdering{
			After:            []string{companyHostDatabaseUnitName},
			DocumentationURL: companyHostSnapshotDocumentation,
		}
	case BuzzMediaServiceName:
		return companyHostUnitOrdering{}
	case BuzzMediaGateServiceName:
		return companyHostUnitOrdering{
			After: []string{BuzzMediaServiceName + ".service"},
			Wants: []string{BuzzMediaServiceName + ".service"},
		}
	case BuzzRelayServiceName:
		return companyHostUnitOrdering{
			After:   []string{companyHostDatabaseUnitName, companyHostCacheUnitName, BuzzMediaServiceName + ".service", BuzzMediaGateServiceName + ".service"},
			Wants:   []string{companyHostCacheUnitName, BuzzMediaServiceName + ".service", BuzzMediaGateServiceName + ".service"},
			BindsTo: []string{companyHostDatabaseUnitName},
		}
	case CapabilitydServiceName:
		return companyHostUnitOrdering{
			After:    []string{CompanyHostPrepareServiceName + ".service", EmbeddingServiceName + ".service"},
			Wants:    []string{EmbeddingServiceName + ".service"},
			Requires: []string{CompanyHostPrepareServiceName + ".service"},
		}
	case BlueclawServiceName:
		return companyHostUnitOrdering{
			SupplementaryGroups: []string{CompanyHostDatabaseUser},
			After:               []string{companyHostDatabaseUnitName, CompanyHostPrepareServiceName + ".service", CapabilitydServiceName + ".service"},
			Wants:               []string{CapabilitydServiceName + ".service"},
			Requires:            []string{CompanyHostPrepareServiceName + ".service"},
			BindsTo:             []string{companyHostDatabaseUnitName},
		}
	case AdmindServiceName:
		return companyHostUnitOrdering{
			After:    []string{CompanyHostPrepareServiceName + ".service", BuzzRelayServiceName + ".service"},
			Wants:    []string{BlueclawServiceName + ".service"},
			Requires: []string{CompanyHostPrepareServiceName + ".service"},
		}
	case ChatdServiceName:
		return companyHostUnitOrdering{
			After: []string{BuzzRelayServiceName + ".service", AdmindServiceName + ".service", BlueclawServiceName + ".service"},
		}
	}
	return companyHostUnitOrdering{}
}

func companyHostOrderingIn(layout CompanyHostLayout, serviceName string) companyHostUnitOrdering {
	ordering := companyHostOrderingFor(serviceName)
	if serviceName == BoxServiceName {
		ordering.Before = unitNamesOf(companyServicesThatStopBeforeTheBox(layout))
	}
	return ordering
}

func companyServicesThatStopBeforeTheBox(layout CompanyHostLayout) []CompanyHostService {
	return slices.DeleteFunc(CompanyHostServices(layout), func(service CompanyHostService) bool {
		return service.Name == CompanyHostWALFollowServiceName || service.Name == CompanyHostFileFollowServiceName
	})
}

func unitNamesOf(services []CompanyHostService) []string {
	names := make([]string, 0, len(services))
	for _, service := range services {
		names = append(names, service.Name+".service")
	}
	return names
}

func systemdUnitFor(layout CompanyHostLayout, service CompanyHostService) string {
	ordering := companyHostOrderingIn(layout, service.Name)
	unit := &strings.Builder{}
	unit.WriteString("[Unit]\nDescription=" + service.Description + "\n")
	if ordering.DocumentationURL != "" {
		unit.WriteString("Documentation=" + ordering.DocumentationURL + "\n")
	}
	unit.WriteString("After=" + strings.Join(append([]string{"network-online.target"}, ordering.After...), " ") + "\n")
	unit.WriteString("Wants=" + strings.Join(append([]string{"network-online.target"}, ordering.Wants...), " ") + "\n")
	writeSystemdList(unit, "Before", ordering.Before)
	writeSystemdList(unit, "Requires", ordering.Requires)
	writeSystemdList(unit, "BindsTo", ordering.BindsTo)
	writeSystemdList(unit, "OnFailure", ordering.OnFailure)
	if service.RestartsWithoutAStartLimit {
		unit.WriteString("StartLimitIntervalSec=0\n")
	}
	if service.WaitsForTheFileAtPath != "" {
		unit.WriteString("ConditionPathExists=" + service.WaitsForTheFileAtPath + "\n")
	}

	unit.WriteString("\n[Service]\n")
	if len(ordering.SupplementaryGroups) > 0 {
		unit.WriteString("SupplementaryGroups=" + strings.Join(ordering.SupplementaryGroups, " ") + "\n")
	}
	if service.RunsOnceAndStays {
		unit.WriteString("Type=oneshot\nRemainAfterExit=yes\nTimeoutStartSec=infinity\n")
	}
	if service.Account == "" {
		unit.WriteString("User=root\n")
	} else {
		unit.WriteString("User=" + service.Account + "\nGroup=" + service.Account + "\n")
	}
	if service.WorkingDirectory != "" {
		unit.WriteString("WorkingDirectory=" + service.WorkingDirectory + "\n")
	}
	unit.WriteString("Environment=PATH=" + layout.SearchPath() + "\n")
	for _, source := range service.Environment {
		writeSystemdEnvironment(unit, source)
	}
	if service.RestartAfterSeconds > 0 {
		unit.WriteString(systemdRestartSetting(service) + "\nRestartSec=" + strconv.Itoa(service.RestartAfterSeconds) + "\n")
	}
	unit.WriteString("ExecStart=" + service.CommandLine() + "\n")
	if service.StartedOnceAnswering != "" {
		unit.WriteString("ExecStartPost=/bin/sh -c 'until curl -fsS -o /dev/null " + service.StartedOnceAnswering + "; do sleep 0.2; done'\n")
	}
	if service.StopTimeoutSeconds > 0 {
		unit.WriteString("KillMode=mixed\nTimeoutStopSec=" + strconv.Itoa(service.StopTimeoutSeconds) + "\n")
	}
	if !service.StartsOnlyWhenAsked {
		unit.WriteString("\n[Install]\nWantedBy=multi-user.target\n")
	}
	return unit.String()
}

func systemdRestartSetting(service CompanyHostService) string {
	if service.RestartsEvenOnACleanExit {
		return "Restart=always"
	}
	return "Restart=on-failure"
}

func writeSystemdList(unit *strings.Builder, name string, values []string) {
	if len(values) == 0 {
		return
	}
	unit.WriteString(name + "=" + strings.Join(values, " ") + "\n")
}

func writeSystemdEnvironment(unit *strings.Builder, source CompanyHostEnvironmentSource) {
	if source.FilePath != "" {
		prefix := ""
		if source.IsOptional {
			prefix = "-"
		}
		unit.WriteString("EnvironmentFile=" + prefix + source.FilePath + "\n")
		return
	}
	unit.WriteString(systemdEnvironmentLines(source.Settings))
}

// CompanyHostSettingsFile is the shipped conffile. Every value in it is the default
// the unit would use anyway; it exists so an operator can change one without editing
// a unit the package owns, and so the object store has an address that is written down.
func CompanyHostSettingsFile() string {
	return strings.Join([]string{
		"# Settings for the company host installed by the internkim package.",
		"# Upgrades keep your edits: the package manager never replaces this file",
		"# without asking. Secrets do not belong here: they live in",
		"# " + CompanyHostSecretsRoot + ", which only root can read.",
		"",
		"# Where the messenger keeps attachments. Any S3-compatible server on this",
		"# box answers here; the access and secret keys live beside the other",
		"# secrets in " + CompanyHostRelayMediaPath + ".",
		"BUZZ_S3_ENDPOINT=http://" + BuzzMediaAddress,
		"BUZZ_S3_BUCKET=" + BuzzMediaBucket,
		"BUZZ_S3_REGION=us-east-1",
		"",
	}, "\n")
}

// CompanyHostPrepareScript is what runs once before the services start: it writes
// the runtime document and the roster the agent starts from, and stages the two
// private files the unprivileged blueclaw user has to read out of a directory only
// root can open. Everything else is a process systemd supervises.
//
// It is rendered here rather than kept as a file of its own so the paths it touches
// are the same constants the units name.
func CompanyHostPrepareScript() string {
	return CompanyHostPrepareScriptFor(LinuxCompanyHostLayout())
}

// CompanyHostPrepareScriptFor renders it for one machine's layout. Every program
// it runs — install, chgrp, chmod, printf, test — is in POSIX and in BSD
// userland, so the script itself crosses; only the paths move.
func CompanyHostPrepareScriptFor(layout CompanyHostLayout) string {
	return fmt.Sprintf(`#!/bin/sh
set -e

: "${DATABASE_URL:?%[1]s names no DATABASE_URL}"
: "${MESSENGER_PLATFORM:?%[1]s names no MESSENGER_PLATFORM}"

[ -r %[2]s ] || { echo "no company identity at %[2]s; run internkim install" >&2; exit 1; }

umask 077
install -d -o root -g %[3]s -m %[26]s %[4]s
install -d -o %[3]s -g %[27]s -m %[28]s %[29]s
install -d -o root -g %[3]s -m 0750 %[5]s
[ -s %[25]s ] || od -An -tx1 -N32 /dev/urandom | tr -d ' \n' > %[25]s
install -o root -g %[3]s -m 0440 %[25]s %[6]s
if [ -r %[7]s ]; then install -o root -g %[3]s -m 0440 %[7]s %[8]s; else rm -f %[8]s; fi
install -o root -g %[3]s -m 0440 %[2]s %[34]s
[ -s %[31]s ] || od -An -tx1 -N32 /dev/urandom | tr -d ' \n' > %[31]s
install -o root -g %[3]s -m 0440 %[31]s %[32]s
install -o root -g %[27]s -m 0440 %[31]s %[33]s
install -d -o %[3]s -g %[3]s -m %[35]s %[9]s
install -d -o %[3]s -g %[3]s -m 0750 %[10]s
install -d -o root -g root -m %[24]s %[11]s
install -d -o %[3]s -g %[3]s -m 0755 %[12]s
install -d -o %[3]s -g %[3]s -m 0755 %[12]s/.blueclaw

if [ -r %[13]s ]; then
  install -o root -g %[3]s -m 0640 %[13]s %[14]s
  echo "runtime document taken from %[13]s"
else
  CAPABILITY_SOCKET_PATH=%[15]s \
  BLUECLAW_BASE_URL=%[16]s \
  CHATD_ENDPOINT=%[17]s \
  WORKSPACE_ROOT_PATH=%[12]s \
  LOG_DIRECTORY_PATH=%[9]s \
  MODEL_API_KEY_PATH=%[8]s \
  MODEL_ROUTE_URL=%[36]s \
  ADMIN_ASSERTION_KEY_PATH=%[6]s \
  SERVICE_TOKEN_PATH=%[32]s \
  POSIX_HELPER_PATH=%[23]s \
  MIGRATION_DIRECTORY_PATH=%[30]s \
    %[18]s --template %[19]s --capabilityd %[20]s --out %[14]s --work %[4]s
  chgrp %[3]s %[14]s
  chmod 0640 %[14]s
fi

install -d -o root -g %[3]s -m %[38]s %[37]s
if [ -r %[21]s ]; then
  install -o %[3]s -g %[3]s -m 0640 %[21]s %[22]s
elif [ ! -s %[22]s ]; then
  printf '{"circles":[],"resourceAccess":[],"channels":[],"retention":{}}\n' > %[22]s
  chown %[3]s:%[3]s %[22]s
  chmod 0640 %[22]s
fi
`,
		CompanyHostEnvironmentPath,
		CompanyHostAgentKeyPath,
		BlueclawUser,
		layout.RunPath,
		layout.RunSecretsPath(),
		layout.RunAssertionKeyPath(),
		CompanyHostModelKeyPath,
		layout.RunModelKeyPath(),
		CompanyHostLogPath,
		CompanyHostBrowserStatePath,
		CompanyHostStateRoot,
		layout.WorkspacePath,
		CompanyHostRuntimeOverridePath,
		layout.RuntimeDocumentPath(),
		layout.CapabilitySocketPath(),
		BlueclawBaseURL,
		CompanyHostChatdEndpoint,
		layout.BinaryPath(RenderCompanyRuntimeName),
		layout.RuntimeTemplatePath(),
		layout.BinaryPath(CapabilitydName),
		CompanyHostPolicyOverridePath,
		layout.PolicyDocumentPath(),
		layout.POSIXHelperPath(),
		fmt.Sprintf("%04o", CompanyHostStateRootMode),
		CompanyHostAssertionKeyPath,
		fmt.Sprintf("%04o", CompanyHostRunPathMode),
		RelayUserName,
		fmt.Sprintf("%04o", CompanyHostACPSocketDirectoryMode),
		layout.ACPSocketDirectoryPath(),
		layout.MigrationPath,
		CompanyHostServiceTokenPath,
		layout.RunServiceTokenPath(),
		layout.RelayServiceTokenPath(),
		layout.RunAgentKeyPath(),
		fmt.Sprintf("%04o", CompanyHostLogDirectoryMode),
		CompanyHostModelRouteURL,
		CompanyHostRosterPath,
		fmt.Sprintf("%04o", CompanyHostRosterDirectoryMode))
}
