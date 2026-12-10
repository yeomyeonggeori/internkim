package blueclaw

import (
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/commandline"
)

func TestTheHostRunsTheAgentBrowserItsCommandVocabularyWasWrittenFor(t *testing.T) {
	if written := commandline.Programs["agent-browser"].Version; written != agentBrowserVersion {
		t.Fatalf("internal/commandline/commands.json speaks agent-browser %s and the host downloads %s", written, agentBrowserVersion)
	}
}
