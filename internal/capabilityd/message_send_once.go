package capabilityd

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"strings"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

func sendIDOfTheRequester(toolContext capabilities.ToolInvokeContext, sendID string) string {
	if sendID == "" {
		return ""
	}
	sender, _ := json.Marshal([]string{strings.TrimSpace(toolContext.RequesterPersonID), strings.ToLower(strings.TrimSpace(toolContext.RequesterEmail)), sendID})
	digest := sha256.Sum256(sender)
	return hex.EncodeToString(digest[:])
}
