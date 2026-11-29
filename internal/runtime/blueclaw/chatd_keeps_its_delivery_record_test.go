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

func TestChatdHoldsTheAgentsMessagesForTheFileJournalOnEveryMachine(t *testing.T) {
	for _, machine := range []struct {
		layout CompanyHostLayout
		wanted string
	}{
		{LinuxCompanyHostLayout(), "/run/internkim-file-follow/barrier.sock"},
		{MacCompanyHostLayout("/opt/homebrew"), "/var/run/internkim-file-follow/barrier.sock"},
	} {
		chatd, isBundled := CompanyHostServiceNamed(machine.layout, ChatdServiceName)
		if !isBundled {
			t.Fatalf("the bundle carries no %s", ChatdServiceName)
		}
		if socketPath, isSet := environmentSettingOf(chatd, "CHATD_FILE_JOURNAL_SOCKET"); !isSet || socketPath != machine.wanted {
			t.Fatalf("chatd is told %q as the file journal's socket, want %s", socketPath, machine.wanted)
		}
	}
}
