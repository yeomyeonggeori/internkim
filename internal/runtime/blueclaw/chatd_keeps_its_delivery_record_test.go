package blueclaw

import (
	"testing"
)

func TestChatdOnTheCompanyHostKeepsItsDeliveryRecordOnDisk(t *testing.T) {
	chatd, isBundled := CompanyHostServiceNamed(LinuxCompanyHostLayout(), ChatdServiceName)
	if !isBundled {
		t.Fatalf("the bundle carries no %s", ChatdServiceName)
	}
	directory, isSet := environmentSettingOf(chatd, "CHATD_STATE_DIRECTORY")
	if !isSet || directory != CompanyHostChatdStatePath {
		t.Fatalf("chatd is told %q as its state directory, want %s", directory, CompanyHostChatdStatePath)
	}
}

func TestChatdHoldsTheAgentsMessagesForTheFileJournalWhereOneRuns(t *testing.T) {
	for _, layout := range []CompanyHostLayout{LinuxCompanyHostLayout(), MacCompanyHostLayout("/opt/homebrew")} {
		chatd, isBundled := CompanyHostServiceNamed(layout, ChatdServiceName)
		if !isBundled {
			t.Fatalf("the bundle carries no %s", ChatdServiceName)
		}
		socketPath, isSet := environmentSettingOf(chatd, "CHATD_FILE_JOURNAL_SOCKET")
		if layout.RunsTheDataServiceScript() != isSet {
			t.Fatalf("a layout that runs the file follower is %v, and chatd is told the file journal's socket %v", layout.RunsTheDataServiceScript(), isSet)
		}
		if isSet && socketPath != CompanyHostFileJournalSocketPath {
			t.Fatalf("chatd is told %q as the file journal's socket, want %s", socketPath, CompanyHostFileJournalSocketPath)
		}
	}
}
