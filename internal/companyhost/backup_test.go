package companyhost

import (
	"archive/tar"
	"bytes"
	"encoding/json"
	"io"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/hostbackup"
	"github.com/yeomyeonggeori/internkim/internal/runtime/blueclaw"
)

func exampleBackup(t *testing.T, manifest hostbackup.Manifest, members map[string]string) string {
	t.Helper()
	archivePath := filepath.Join(t.TempDir(), "internkim-backup-20261001T000000Z.tar")
	writer, errorValue := hostbackup.Create(archivePath)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	for _, name := range []string{hostbackup.DatabaseMemberName(blueclaw.BlueclawDatabaseName), hostbackup.FilesMemberName} {
		if errorValue := writer.AddMember(name, func(output io.Writer) error {
			_, errorValue := io.WriteString(output, members[name])
			return errorValue
		}); errorValue != nil {
			t.Fatal(errorValue)
		}
	}
	if _, errorValue := writer.Finish(manifest); errorValue != nil {
		t.Fatal(errorValue)
	}
	return archivePath
}

func restorableManifest() hostbackup.Manifest {
	return hostbackup.Manifest{
		CreatedAt:       time.Now(),
		CompanyID:       "00000000-0000-4000-8000-000000000001",
		PostgreSQLMajor: 17,
		FileRoots:       []string{stateRole, workspaceRole},
	}
}

func machineRunningPostgreSQL(major string) *recordedMachine {
	return &recordedMachine{answers: map[string]string{"runuser": major + "\n"}}
}

func refusalOf(t *testing.T, archivePath string, machine *recordedMachine) error {
	t.Helper()
	_, errorValue := restoreWhileLocked(linuxPlatform{}, RestoreRequest{ArchivePath: archivePath, Now: time.Now()}, t.TempDir(), machine, io.Discard)
	if errorValue == nil {
		t.Fatal("the restore went ahead")
	}
	for _, run := range machine.runs {
		if run[0] != "runuser" {
			t.Errorf("the restore ran %v before it refused", run)
		}
	}
	return errorValue
}

func TestATamperedMemberIsRefusedBeforeAnythingChanges(t *testing.T) {
	archivePath := exampleBackup(t, restorableManifest(), map[string]string{
		hostbackup.DatabaseMemberName(blueclaw.BlueclawDatabaseName): "the agent's ledger",
		hostbackup.FilesMemberName:                                   "files",
	})
	document, _ := os.ReadFile(archivePath)
	document[bytes.Index(document, []byte("ledger"))] ^= 0xFF
	if errorValue := os.WriteFile(archivePath, document, 0o600); errorValue != nil {
		t.Fatal(errorValue)
	}
	errorValue := refusalOf(t, archivePath, machineRunningPostgreSQL("17"))
	if !strings.Contains(errorValue.Error(), "refused before anything changed") || !strings.Contains(errorValue.Error(), "blueclaw.dump") {
		t.Errorf("the refusal does not name the changed member: %v", errorValue)
	}
}

func TestABackupFromANewerFormatIsRefusedBeforeAnythingChanges(t *testing.T) {
	var held bytes.Buffer
	writer := tar.NewWriter(&held)
	document, _ := json.Marshal(map[string]any{"format": hostbackup.FormatName, "formatVersion": hostbackup.FormatVersion + 1})
	writer.WriteHeader(&tar.Header{Name: hostbackup.ManifestName, Mode: 0o600, Size: int64(len(document)), Typeflag: tar.TypeReg})
	writer.Write(document)
	writer.Close()
	archivePath := filepath.Join(t.TempDir(), "newer.tar")
	os.WriteFile(archivePath, held.Bytes(), 0o600)

	machine := machineRunningPostgreSQL("17")
	errorValue := refusalOf(t, archivePath, machine)
	if !strings.Contains(errorValue.Error(), "format 2") || len(machine.runs) != 0 {
		t.Errorf("the refusal was %v after running %v", errorValue, machine.runs)
	}
}

func dumpWithFormat(major byte, minor byte) string {
	return "PGDMP" + string([]byte{major, minor, 0})
}

func TestADumpMadeByANewerMajorInTheFormatTheHostReadsIsAccepted(t *testing.T) {
	archivePath := exampleBackup(t, restorableManifest(), map[string]string{
		hostbackup.DatabaseMemberName(blueclaw.BlueclawDatabaseName): dumpWithFormat(1, 14),
		hostbackup.FilesMemberName:                                   "files",
	})
	archive, errorValue := checkTheArchive(linuxPlatform{}, RestoreRequest{ArchivePath: archivePath, Now: time.Now()}, machineRunningPostgreSQL("14"))
	if errorValue != nil {
		t.Fatalf("a PostgreSQL 17 backup in format 1.14 was refused on PostgreSQL 14: %v", errorValue)
	}
	if archive.Manifest.PostgreSQLMajor != 17 {
		t.Errorf("the archive was not the one written: %+v", archive.Manifest)
	}
}

func TestADumpInAFormatNewerThanTheHostReadsIsRefused(t *testing.T) {
	archivePath := exampleBackup(t, restorableManifest(), map[string]string{
		hostbackup.DatabaseMemberName(blueclaw.BlueclawDatabaseName): dumpWithFormat(1, 15),
		hostbackup.FilesMemberName:                                   "files",
	})
	errorValue := refusalOf(t, archivePath, machineRunningPostgreSQL("14"))
	for _, wanted := range []string{"format 1.15", "PostgreSQL 14", "up to 1.14", "PostgreSQL 16 or newer"} {
		if !strings.Contains(errorValue.Error(), wanted) {
			t.Errorf("the refusal lacks %q: %v", wanted, errorValue)
		}
	}
}

func TestTheNewestFormatEachMajorReads(t *testing.T) {
	cases := map[int]string{14: "1.14", 15: "1.14", 16: "1.15", 17: "1.16", 18: "1.16"}
	for major, wanted := range cases {
		if got := newestFormatReadBy(major).String(); got != wanted {
			t.Errorf("PostgreSQL %d reads up to %s, want %s", major, got, wanted)
		}
	}
}

func TestABackupWithoutTheCompanysKeysIsRefused(t *testing.T) {
	manifest := restorableManifest()
	manifest.FileRoots = []string{workspaceRole}
	archivePath := exampleBackup(t, manifest, map[string]string{hostbackup.FilesMemberName: "files"})
	if errorValue := refusalOf(t, archivePath, machineRunningPostgreSQL("17")); !strings.Contains(errorValue.Error(), "keys") {
		t.Errorf("the refusal was %v", errorValue)
	}
}

func TestABackupMadeByANewerPackageIsRefused(t *testing.T) {
	if errorValue := refuseANewerPackage("2026.10.02.000000", "2026.10.01.235959"); errorValue == nil {
		t.Error("a backup from a newer package was accepted")
	}
	if errorValue := refuseANewerPackage("2026.10.01.000000", "2026.10.01.000000"); errorValue != nil {
		t.Errorf("a backup from the same package was refused: %v", errorValue)
	}
	if errorValue := refuseANewerPackage("2026.09.30.120000", "2026.10.01.000000"); errorValue != nil {
		t.Errorf("a backup from an older package was refused: %v", errorValue)
	}
	if errorValue := refuseANewerPackage("2026.10.02.000000", "0.0.1"); errorValue != nil {
		t.Errorf("a backup from a date version was refused by 0.0.1: %v", errorValue)
	}
	if errorValue := refuseANewerPackage("0.0.1+3", "2026.10.01.000000"); errorValue == nil {
		t.Error("a 0.0.1+3 backup was accepted by an older date version")
	}
	if errorValue := refuseANewerPackage("1:0.0.1+194", "1:0.0.2"); errorValue != nil {
		t.Errorf("a backup from 0.0.1+194 was refused by 0.0.2: %v", errorValue)
	}
	if errorValue := refuseANewerPackage("1:0.0.2", "1:0.0.1+194"); errorValue == nil {
		t.Error("a 0.0.2 backup was accepted by 0.0.1+194")
	}
	if errorValue := refuseANewerPackage("2026.10.02.000000", ""); errorValue != nil {
		t.Errorf("a development build with no version refused a backup: %v", errorValue)
	}
}

func TestPruningKeepsTheNewestBackupsAndNothingElseIsTouched(t *testing.T) {
	directory := t.TempDir()
	stamps := []string{"20260925T030000Z", "20260926T030000Z", "20260927T030000Z", "20260928T030000Z", "20260929T030000Z"}
	for _, stamp := range stamps {
		os.WriteFile(filepath.Join(directory, backupArchivePrefix+stamp+backupArchiveSuffix), []byte("x"), 0o600)
	}
	keptByHand := []string{"before-the-upgrade.tar", ".internkim-backup-20260930T030000Z.tar.partial", backupLockFileName}
	for _, name := range keptByHand {
		os.WriteFile(filepath.Join(directory, name), []byte("x"), 0o600)
	}
	pruned, errorValue := pruneBackups(directory, 3)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	if len(pruned) != 2 || !strings.HasSuffix(pruned[0], stamps[0]+backupArchiveSuffix) || !strings.HasSuffix(pruned[1], stamps[1]+backupArchiveSuffix) {
		t.Errorf("pruned %v, not the two oldest", pruned)
	}
	remaining, _ := backupArchivesIn(directory)
	if len(remaining) != 3 || remaining[0] != backupArchivePrefix+stamps[2]+backupArchiveSuffix {
		t.Errorf("kept %v", remaining)
	}
	for _, name := range keptByHand {
		if _, errorValue := os.Stat(filepath.Join(directory, name)); errorValue != nil {
			t.Errorf("pruning removed %s, which it did not write", name)
		}
	}
}

func TestKeepingZeroPrunesNothing(t *testing.T) {
	directory := t.TempDir()
	os.WriteFile(filepath.Join(directory, backupArchivePrefix+"20260925T030000Z"+backupArchiveSuffix), []byte("x"), 0o600)
	if pruned, _ := pruneBackups(directory, 0); len(pruned) != 0 {
		t.Errorf("keep 0 pruned %v", pruned)
	}
}

func TestEveryRootABackupTakesIsOneARestoreCanPlace(t *testing.T) {
	roles := map[string]bool{}
	for _, root := range hostFileRoots(blueclaw.LinuxCompanyHostLayout()) {
		if roles[root.Role] {
			t.Errorf("two roots are called %s", root.Role)
		}
		roles[root.Role] = true
		if strings.HasPrefix(blueclaw.CompanyHostBackupsPath+"/", strings.TrimRight(root.Path, "/")+"/") {
			t.Errorf("%s holds the backups directory, so every backup would carry the ones before it", root.Path)
		}
	}
	if !roles[stateRole] {
		t.Error("no root holds the company's keys")
	}
}

func TestABackupClearsWhatAnInterruptedOneLeftAndNothingElse(t *testing.T) {
	directory := t.TempDir()
	finished := backupArchivePrefix + "20260929T030000Z" + backupArchiveSuffix
	interrupted := "." + backupArchivePrefix + "20260930T030000Z" + backupArchiveSuffix + backupPartialExtension
	for _, name := range []string{finished, interrupted, "before-the-upgrade.tar"} {
		os.WriteFile(filepath.Join(directory, name), []byte("x"), 0o600)
	}
	os.MkdirAll(filepath.Join(directory, backupScratchPattern+"123", "nested"), 0o700)
	if errorValue := removeWhatAnInterruptedBackupLeft(directory); errorValue != nil {
		t.Fatal(errorValue)
	}
	entries, _ := os.ReadDir(directory)
	names := []string{}
	for _, entry := range entries {
		names = append(names, entry.Name())
	}
	if strings.Join(names, " ") != "before-the-upgrade.tar "+finished {
		t.Errorf("left %v", names)
	}
}

func TestEveryCommandRunAsAnotherAccountStartsFromANeutralDirectory(t *testing.T) {
	machine := &recordedMachine{answers: map[string]string{"runuser": "15\n"}}
	platform := linuxPlatform{}
	if _, errorValue := databaseMajor(platform, machine); errorValue != nil {
		t.Fatalf("read the major: %v", errorValue)
	}
	dumpDatabase(platform, machine, blueclaw.BlueclawDatabaseName, io.Discard)
	restoreDatabase(platform, machine, blueclaw.BlueclawDatabaseName, strings.NewReader(""), "")
	listDump(platform, machine, strings.NewReader(""))
	ownersInDump(platform, machine, strings.NewReader(""))
	if errorValue := prepareDatabases(platform, machine, companyHostSettings{DatabasePassword: "password"}, io.Discard); errorValue != nil {
		t.Fatalf("prepare the databases: %v", errorValue)
	}
	asAnotherAccount := 0
	for _, run := range machine.runs {
		if run[0] != "runuser" {
			continue
		}
		asAnotherAccount++
		separator := slices.Index(run, "--")
		if separator < 0 || !slices.Equal(run[separator+1:separator+3], []string{"env", "--chdir=/"}) {
			t.Errorf("%v runs from whatever directory the person ran internkim in", run)
		}
	}
	if asAnotherAccount < 6 {
		t.Fatalf("only %d commands ran as another account: %v", asAnotherAccount, machine.runs)
	}
}

func TestABackupDoesNotCarryTheRelaysInFlightMessages(t *testing.T) {
	relayState := t.TempDir()
	for name, content := range map[string]string{
		"sessions.json":            "{}",
		"inbound/x.json":           "a message whose turn had not finished",
		"inbound/y.json.1.writing": "half written",
		"inbound/z.settled":        "delivered",
	} {
		if errorValue := os.MkdirAll(filepath.Dir(filepath.Join(relayState, name)), 0o755); errorValue != nil {
			t.Fatal(errorValue)
		}
		if errorValue := os.WriteFile(filepath.Join(relayState, name), []byte(content), 0o600); errorValue != nil {
			t.Fatal(errorValue)
		}
	}
	roots := []hostbackup.FileRoot{}
	for _, root := range hostFileRoots(blueclaw.LinuxCompanyHostLayout()) {
		if root.Role == relayRole {
			root.Path = relayState
			roots = append(roots, root)
		}
	}
	var archived bytes.Buffer
	if _, errorValue := hostbackup.WriteFiles(&archived, roots, hostbackup.SQLiteSnapshots{ScratchDirectoryPath: t.TempDir()}); errorValue != nil {
		t.Fatal(errorValue)
	}
	restored := filepath.Join(t.TempDir(), "relay")
	if _, errorValue := hostbackup.ExtractFiles(&archived, []hostbackup.FileRoot{{Role: relayRole, Path: restored}}); errorValue != nil {
		t.Fatal(errorValue)
	}
	for name, wanted := range map[string]bool{"sessions.json": true, "inbound/z.settled": true, "inbound/x.json": false, "inbound/y.json.1.writing": false} {
		_, errorValue := os.Lstat(filepath.Join(restored, name))
		if (errorValue == nil) != wanted {
			t.Errorf("%s restored = %v, want %v", name, errorValue == nil, wanted)
		}
	}
}

func TestABackupStartsOnceTheSnapshotBesideItIsDone(t *testing.T) {
	directory := t.TempDir()
	releaseTheSnapshot, errorValue := holdTheBackupLock(directory)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	isWaiting, saysItWaits := io.Pipe()
	started := make(chan error, 1)
	go func() {
		release, errorValue := waitForTheBackupLock(directory, saysItWaits)
		if errorValue == nil {
			release()
		}
		started <- errorValue
	}()
	if _, errorValue := isWaiting.Read(make([]byte, 256)); errorValue != nil {
		t.Fatal(errorValue)
	}
	select {
	case errorValue := <-started:
		t.Fatalf("the backup did not wait for the snapshot: %v", errorValue)
	default:
	}

	releaseTheSnapshot()

	select {
	case errorValue := <-started:
		if errorValue != nil {
			t.Fatalf("the backup was refused after the snapshot ended: %v", errorValue)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("the backup never started after the snapshot ended")
	}
}
