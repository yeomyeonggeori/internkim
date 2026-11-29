package filestream

import (
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"testing"
)

var chatdBarrierWord = regexp.MustCompile(`(?m)^const (barrierRequest|barrierKept|barrierUnjournaled) = "([^"]*)";$`)

func TestChatdAsksTheBarrierInTheWordsItAnswers(t *testing.T) {
	_, thisFile, _, _ := runtime.Caller(0)
	chatdClient := filepath.Join(filepath.Dir(thisFile), "..", "..", ".dependency", "blueclaw", "chatd", "src", "adapters", "buzz", "file-journal.ts")
	source, errorValue := os.ReadFile(chatdClient)
	if errorValue != nil {
		t.Fatalf("reading chatd's barrier client at %s: %v", chatdClient, errorValue)
	}
	chatdWords := map[string]string{}
	for _, found := range chatdBarrierWord.FindAllStringSubmatch(string(source), -1) {
		chatdWords[found[1]] = found[2]
	}
	for name, ours := range map[string]string{"barrierRequest": barrierRequest, "barrierKept": barrierKept, "barrierUnjournaled": barrierUnjournaled} {
		if chatdWords[name] != ours {
			t.Errorf("chatd's %s is %q and the barrier's is %q", name, chatdWords[name], ours)
		}
	}
}
