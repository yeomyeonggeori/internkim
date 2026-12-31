package blueclaw

import (
	"slices"
	"strings"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/modelladder"
)

func TestTheWordsServerRunsAsItsOwnAccountWithoutTheCompanysSecrets(t *testing.T) {
	for _, layout := range []CompanyHostLayout{LinuxCompanyHostLayout(), MacCompanyHostLayout(testHomebrewPrefix)} {
		service, isDeclared := CompanyHostServiceNamed(layout, WordsServiceName)
		if !isDeclared || service.Account != WordsUserName {
			t.Fatalf("%s is declared %v and runs as %q", WordsServiceName, isDeclared, service.Account)
		}
		if !service.RestartsEvenOnACleanExit {
			t.Error("the words server ends itself to give its memory back, and nothing would start it again")
		}
		wanted := []string{
			layout.BinaryPath("internkim-words"),
			"-listen", "127.0.0.1:18097",
			"-library", layout.LibraryRoot + "/litert-lm/liblitert-lm",
			"-store", layout.DownloadCachePath + "/words-model",
			"-cache", layout.DownloadCachePath + "/words",
		}
		if !slices.Equal(service.Command, wanted) {
			t.Errorf("the words server starts as %q, not %q", service.Command, wanted)
		}
		for _, source := range service.Environment {
			if source.FilePath != "" {
				t.Errorf("the words server reads %s", source.FilePath)
			}
		}
	}
}

func TestTheWordsServersDirectoriesAreItsOwn(t *testing.T) {
	layout := LinuxCompanyHostLayout()
	for _, path := range []string{layout.WordsModelStorePath(), layout.WordsCachePath()} {
		line := "d " + path + " 0755 " + WordsUserName + " " + WordsUserName + " -"
		if !strings.Contains(CompanyHostTmpfilesFile(), line+"\n") {
			t.Errorf("tmpfiles does not declare %q", line)
		}
	}
}

func TestNoHostDownloadsTheWordsModelBeforeSomebodyNeedsIt(t *testing.T) {
	for _, asset := range HostAssets() {
		if asset.Name == modelladder.WordsModel {
			t.Fatal("every host would download the words model as it starts")
		}
	}
	if asset := WordsModelAsset(); asset.Name != modelladder.WordsModel {
		t.Fatalf("the agent asks for %s and the host keeps %s", modelladder.WordsModel, asset.Name)
	}
}

func TestNothingWaitsForTheWordsServer(t *testing.T) {
	for _, serviceName := range []string{CapabilitydServiceName, BlueclawServiceName} {
		ordering := companyHostOrderingFor(serviceName)
		for _, units := range [][]string{ordering.After, ordering.Wants, ordering.Requires, ordering.BindsTo} {
			if slices.Contains(units, WordsServiceName+".service") {
				t.Fatalf("%s waits for the words server", serviceName)
			}
		}
	}
}
