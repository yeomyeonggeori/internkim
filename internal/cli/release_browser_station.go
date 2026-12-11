package cli

import (
	"encoding/json"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"

	"github.com/yeomyeonggeori/internkim/internal/runtime/blueclaw"
)

const (
	browserStationFormatName   = "browser-station"
	browserStationProgramName  = "internkim-browser-station"
	browserStationManifestName = browserStationProgramName + ".json"
	browserStationPackage      = "./cmd/" + browserStationProgramName
)

var desktopAppTargets = []string{blueclaw.HostPayloadDarwinArm64}

type browserStationRelease struct {
	Program string             `json:"program"`
	Moli    browserStationMoli `json:"moli"`
}

type browserStationMoli struct {
	Version           string `json:"version"`
	URL               string `json:"url"`
	SHA256            string `json:"sha256"`
	PathInsideArchive string `json:"pathInsideArchive"`
}

func browserStationAssetName(target string) string {
	return browserStationProgramName + "-" + target
}

func browserStationAssetNames() []string {
	names := []string{browserStationManifestName}
	for _, target := range desktopAppTargets {
		names = append(names, browserStationAssetName(target))
	}
	return names
}

func buildBrowserStations(repositoryRootPath string, outputDirectory string, output io.Writer) error {
	manifest := map[string]browserStationRelease{}
	for _, target := range desktopAppTargets {
		release, errorValue := buildBrowserStation(repositoryRootPath, target, outputDirectory)
		if errorValue != nil {
			return errorValue
		}
		manifest[target] = release
		fmt.Fprintf(output, "built %s\n", filepath.Join(outputDirectory, release.Program))
	}
	return writeBrowserStationManifest(filepath.Join(outputDirectory, browserStationManifestName), manifest)
}

func buildBrowserStation(repositoryRootPath string, target string, outputDirectory string) (browserStationRelease, error) {
	moli, errorValue := moliPinnedFor(target)
	if errorValue != nil {
		return browserStationRelease{}, errorValue
	}
	program := browserStationAssetName(target)
	operatingSystem, architecture, _ := strings.Cut(target, "-")
	command := exec.Command("go", "build", "-trimpath", "-ldflags", "-s -w", "-o", filepath.Join(outputDirectory, program), browserStationPackage)
	command.Dir = repositoryRootPath
	command.Env = append(os.Environ(), "GOOS="+operatingSystem, "GOARCH="+architecture, "CGO_ENABLED=0")
	if commandOutput, errorValue := command.CombinedOutput(); errorValue != nil {
		return browserStationRelease{}, fmt.Errorf("compile %s for %s: %s", browserStationProgramName, target, strings.TrimSpace(string(commandOutput)))
	}
	return browserStationRelease{Program: program, Moli: moli}, nil
}

func moliPinnedFor(target string) (browserStationMoli, error) {
	downloads, errorValue := blueclaw.HostPayloadDownloadsForTarget(target)
	if errorValue != nil {
		return browserStationMoli{}, errorValue
	}
	for _, download := range downloads {
		if download.ProgramName == blueclaw.DeviceBrowserName {
			return browserStationMoli{Version: download.Version, URL: download.URL, SHA256: download.SHA256, PathInsideArchive: download.PathInsideArchive}, nil
		}
	}
	return browserStationMoli{}, fmt.Errorf("no %s is pinned for %s, so its browser station has no browser to run", blueclaw.DeviceBrowserName, target)
}

func writeBrowserStationManifest(path string, manifest map[string]browserStationRelease) error {
	document, errorValue := json.MarshalIndent(manifest, "", "  ")
	if errorValue != nil {
		return errorValue
	}
	return os.WriteFile(path, append(document, '\n'), 0o644)
}
