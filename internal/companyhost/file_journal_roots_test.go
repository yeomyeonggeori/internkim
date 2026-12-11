package companyhost

import (
	"path/filepath"
	"strings"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/runtime/blueclaw"
)

func TestTheRecordsOfWhatTheAgentWasHandedFollowTheCompanyToTheBoxThatTakesIt(t *testing.T) {
	for _, path := range []string{
		filepath.Join(blueclaw.CompanyHostChatdStatePath, "delivered-messages.jsonl"),
		filepath.Join(blueclaw.RelayStateDirectoryPath(blueclaw.CompanyHostRelayStateDirectoryName), "inbound", "0123abcd.settled"),
	} {
		if !isJournaled(path) {
			t.Fatalf("%s is not in the file journal, so a box taking the company over would hand the agent messages it already answered", path)
		}
	}
}

func isJournaled(path string) bool {
	for _, root := range JournaledFileRoots(blueclaw.LinuxCompanyHostLayout(), "barrier") {
		relative, errorValue := filepath.Rel(root.Path, path)
		if errorValue != nil || strings.HasPrefix(relative, "..") {
			continue
		}
		if !root.Excludes(relative) {
			return true
		}
	}
	return false
}
