package cli

import (
	"debug/macho"
	"encoding/json"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/runtime/blueclaw"
)

func TestTheBrowserStationIsBuiltForTheDesktopAppBesideTheMoliItsHostPins(t *testing.T) {
	repositoryRootPath, errorValue := resolveRepositoryRootPath()
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	directory := t.TempDir()
	if errorValue := buildBrowserStations(repositoryRootPath, directory, io.Discard); errorValue != nil {
		t.Fatal(errorValue)
	}
	program, errorValue := macho.Open(filepath.Join(directory, "internkim-browser-station-darwin-arm64"))
	if errorValue != nil {
		t.Fatalf("the station for darwin-arm64 is not a Mach-O program: %v", errorValue)
	}
	defer program.Close()
	if program.Cpu != macho.CpuArm64 {
		t.Errorf("the station for darwin-arm64 runs on %v", program.Cpu)
	}
	manifest := readBrowserStationManifest(t, filepath.Join(directory, browserStationManifestName))
	moli := pinnedDownloadOf(t, blueclaw.HostPayloadDarwinArm64, blueclaw.DeviceBrowserName)
	expected := browserStationRelease{
		Program: "internkim-browser-station-darwin-arm64",
		Moli:    browserStationMoli{Version: moli.Version, URL: moli.URL, SHA256: moli.SHA256, PathInsideArchive: moli.PathInsideArchive},
	}
	if len(manifest) != 1 || manifest[blueclaw.HostPayloadDarwinArm64] != expected {
		t.Errorf("the manifest reads %+v, wanted darwin-arm64 to be %+v", manifest, expected)
	}
}

func TestAReleaseCarriesTheBrowserStationAndItsManifestInItsChecksums(t *testing.T) {
	checksums, errorValue := os.ReadFile(filepath.Join(releaseDirectoryWithEveryAsset(t), releaseChecksumsName))
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	for _, name := range []string{"internkim-browser-station-darwin-arm64", "internkim-browser-station.json"} {
		if !strings.Contains(string(checksums), "  "+name+"\n") {
			t.Errorf("SHA256SUMS does not list %s:\n%s", name, checksums)
		}
	}
}

func TestOnlyTheBrowserStationFormatBuildsTheStation(t *testing.T) {
	chosen, errorValue := releaseFormatsNamed(browserStationFormatName)
	if errorValue != nil || len(chosen.Linux) != 0 || chosen.Homebrew || !chosen.BrowserStation {
		t.Fatalf("browser-station chose %+v (%v)", chosen, errorValue)
	}
	chosen, errorValue = releaseFormatsNamed("deb")
	if errorValue != nil || chosen.BrowserStation {
		t.Fatalf("deb chose %+v (%v)", chosen, errorValue)
	}
}

func readBrowserStationManifest(t *testing.T, path string) map[string]browserStationRelease {
	t.Helper()
	document, errorValue := os.ReadFile(path)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	manifest := map[string]browserStationRelease{}
	if errorValue := json.Unmarshal(document, &manifest); errorValue != nil {
		t.Fatal(errorValue)
	}
	return manifest
}

func pinnedDownloadOf(t *testing.T, target string, programName string) blueclaw.HostPayloadDownload {
	t.Helper()
	downloads, errorValue := blueclaw.HostPayloadDownloadsForTarget(target)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	for _, download := range downloads {
		if download.ProgramName == programName {
			return download
		}
	}
	t.Fatalf("%s pins no %s", target, programName)
	return blueclaw.HostPayloadDownload{}
}
