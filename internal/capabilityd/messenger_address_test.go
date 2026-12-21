package capabilityd

import (
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/runtime/blueclaw"
)

func TestAThreadAddressReadsBackAsItsChannelAndRoot(t *testing.T) {
	address := blueclaw.MessengerThreadAddress("direct-1", "root-1")
	if channel, root := buzzReplyTargetChannel(address), buzzReplyTargetRoot(address); channel != "direct-1" || root != "root-1" {
		t.Fatalf("%q reads back as channel %q root %q", address, channel, root)
	}
}
