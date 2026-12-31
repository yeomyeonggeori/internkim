package blueclaw

import (
	"slices"
	"strings"
	"testing"
)

func TestTheEmbeddingServerRunsTheLibraryModelOnLoopbackAsItsOwnAccount(t *testing.T) {
	for _, layout := range []CompanyHostLayout{LinuxCompanyHostLayout(), MacCompanyHostLayout(testHomebrewPrefix)} {
		service, isDeclared := CompanyHostServiceNamed(layout, EmbeddingServiceName)
		if !isDeclared {
			t.Fatalf("the bundle declares no %s", EmbeddingServiceName)
		}
		wanted := []string{
			layout.BinaryPath("internkim-embedding"),
			"-listen", "127.0.0.1:18095",
			"-library", layout.LibraryRoot + "/litert-lm/liblitert-lm",
			"-model", layout.LibraryRoot + "/models/embeddinggemma-2-text-270m.litertlm",
			"-cache", layout.DownloadCachePath + "/embedding",
		}
		if !slices.Equal(service.Command, wanted) {
			t.Errorf("the embedding server starts as %q, not %q", service.Command, wanted)
		}
		if service.Account != EmbeddingUserName {
			t.Errorf("the embedding server runs as %q", service.Account)
		}
	}
}

func TestTheEmbeddingServerAndCapabilitydAgreeOnTheAddress(t *testing.T) {
	capability, _ := CompanyHostServiceNamed(LinuxCompanyHostLayout(), CapabilitydServiceName)
	index := slices.Index(capability.Command, "--embedding-url")
	if index < 0 || capability.Command[index+1] != "http://"+EmbeddingListenAddress {
		t.Fatalf("capabilityd is started as %v and does not reach the embedding server at %s", capability.Command, EmbeddingListenAddress)
	}
}

func TestTheEmbeddingAccountIsDeclaredAndTheServerStartsBeforeCapabilityd(t *testing.T) {
	if !strings.Contains(CompanyHostSysusersFile(), "u "+EmbeddingUserName+" - ") {
		t.Fatalf("sysusers declares no %s:\n%s", EmbeddingUserName, CompanyHostSysusersFile())
	}
	capabilityd := companyHostOrderingFor(CapabilitydServiceName)
	if !slices.Contains(capabilityd.After, EmbeddingServiceName+".service") || !slices.Contains(capabilityd.Wants, EmbeddingServiceName+".service") {
		t.Fatalf("capabilityd is ordered %+v and does not wait for the embedding server", capabilityd)
	}
	if slices.Contains(capabilityd.Requires, EmbeddingServiceName+".service") {
		t.Fatal("capabilityd serves tools that never embed, so a failed embedding server must not take it down")
	}
}

func TestTheEmbeddingCacheIsTheEmbeddingAccounts(t *testing.T) {
	line := "d " + LinuxCompanyHostLayout().EmbeddingCachePath() + " 0755 " + EmbeddingUserName + " " + EmbeddingUserName + " -"
	if !strings.Contains(CompanyHostTmpfilesFile(), line+"\n") {
		t.Fatalf("tmpfiles does not declare %q:\n%s", line, CompanyHostTmpfilesFile())
	}
}

func TestTheEmbeddingServerIsNotGivenTheCompanysSecrets(t *testing.T) {
	service, _ := CompanyHostServiceNamed(LinuxCompanyHostLayout(), EmbeddingServiceName)
	for _, source := range service.Environment {
		if source.FilePath != "" {
			t.Fatalf("the embedding server reads %s, and an unprivileged account that reads files is one that can leak them", source.FilePath)
		}
	}
}
