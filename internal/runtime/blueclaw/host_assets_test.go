package blueclaw

import (
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"testing"
)

func TestEveryHostAssetIsPinnedByCommitChecksumAndSizeOverHTTPS(t *testing.T) {
	commit := regexp.MustCompile("^[0-9a-f]{40}$")
	digest := regexp.MustCompile("^[0-9a-f]{64}$")
	names := map[string]bool{}
	for _, asset := range HostAssets() {
		if !commit.MatchString(asset.Revision) || !digest.MatchString(asset.SHA256) || asset.SizeBytes <= 0 {
			t.Errorf("%s is pinned as %+v", asset.Name, asset)
		}
		expectedPrefix := "https://huggingface.co/" + asset.Repository + "/resolve/" + asset.Revision + "/"
		if !strings.HasPrefix(asset.URL, expectedPrefix) || !strings.HasSuffix(asset.URL, "/"+asset.FileName) {
			t.Errorf("%s is fetched from %s, not from the commit it is pinned at", asset.Name, asset.URL)
		}
		if names[asset.Name] {
			t.Errorf("two assets are named %s", asset.Name)
		}
		names[asset.Name] = true
	}
}

func TestEverySpeechServerModelIsAnAssetForSpeech(t *testing.T) {
	speechAssets := map[string]bool{}
	for _, asset := range HostAssetsFor(HostAssetPurposeSpeech) {
		speechAssets[asset.Name] = true
	}
	for _, model := range SpeechServerModels() {
		if !speechAssets[model.AssetName] {
			t.Errorf("the speech server serves %s from %s, which is no speech asset", model.ID, model.AssetName)
		}
		delete(speechAssets, model.AssetName)
	}
	if len(speechAssets) != 0 {
		t.Errorf("speech assets nothing serves: %v", speechAssets)
	}
}

func TestTheStoreKeepsAsManyVersionsAsShipHostKeepsPackages(t *testing.T) {
	script, errorValue := os.ReadFile(filepath.Join("..", "..", "..", "tools", "ship-host"))
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	found := regexp.MustCompile("(?m)^HOST_PACKAGES_KEPT = (\\d+)$").FindSubmatch(script)
	if found == nil {
		t.Fatal("tools/ship-host sets no HOST_PACKAGES_KEPT, so this test reads the wrong place")
	}
	if kept, _ := strconv.Atoi(string(found[1])); kept != HostVersionsKept {
		t.Fatalf("tools/ship-host keeps %d packages to roll back to and the asset store keeps the files of %d versions", kept, HostVersionsKept)
	}
}

func TestTheAssetStoreIsTheAssetAccountsAndEveryAccountReadsIt(t *testing.T) {
	line := "d " + LinuxCompanyHostLayout().HostAssetStorePath() + " 0755 " + HostAssetsUserName + " " + HostAssetsUserName + " -"
	if !strings.Contains(CompanyHostTmpfilesFile(), line+"\n") {
		t.Fatalf("tmpfiles does not declare %q:\n%s", line, CompanyHostTmpfilesFile())
	}
}

func TestTheSpeechServicesRunAsTheirOwnAccountsAndNothingWaitsForSpeech(t *testing.T) {
	for _, layout := range []CompanyHostLayout{LinuxCompanyHostLayout(), MacCompanyHostLayout("/opt/homebrew")} {
		for serviceName, account := range map[string]string{HostAssetsServiceName: HostAssetsUserName, SpeechServiceName: SpeechUserName} {
			service, isDeclared := CompanyHostServiceNamed(layout, serviceName)
			if !isDeclared || service.Account != account {
				t.Fatalf("%s is declared %v and runs as %q, not %s", serviceName, isDeclared, service.Account, account)
			}
			if service.StartedOnceAnswering != "" {
				t.Fatalf("%s holds up its start until it answers, and the models it waits for take longer than an install waits", serviceName)
			}
		}
		speech, _ := CompanyHostServiceNamed(layout, SpeechServiceName)
		if !slices.Contains(speech.Command, layout.SpeechServerPath()) || !slices.Contains(speech.Command, layout.HostAssetStorePath()) {
			t.Fatalf("the speech service starts %v", speech.Command)
		}
	}
	for _, serviceName := range []string{CapabilitydServiceName, BlueclawServiceName} {
		ordering := companyHostOrderingFor(serviceName)
		for _, units := range [][]string{ordering.After, ordering.Wants, ordering.Requires, ordering.BindsTo} {
			if slices.Contains(units, SpeechServiceName+".service") {
				t.Fatalf("%s waits for the speech server", serviceName)
			}
		}
	}
	for _, account := range []string{HostAssetsUserName, SpeechUserName} {
		if !strings.Contains(CompanyHostSysusersFile(), "u "+account+" - ") {
			t.Fatalf("sysusers declares no %s:\n%s", account, CompanyHostSysusersFile())
		}
	}
}
