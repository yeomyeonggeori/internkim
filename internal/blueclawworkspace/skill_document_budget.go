package blueclawworkspace

import (
	"fmt"
	"strings"
)

const (
	MaximumSkillDocumentBytes = 15000
	MaximumSkillDocumentLines = 300
)

func CheckSkillDocumentBudget(document []byte) error {
	if len(document) > MaximumSkillDocumentBytes {
		return fmt.Errorf("is %d bytes; keep SKILL.md under %d bytes and move details into references, scripts, or assets", len(document), MaximumSkillDocumentBytes)
	}
	if lineCount := skillDocumentLineCount(string(document)); lineCount > MaximumSkillDocumentLines {
		return fmt.Errorf("is %d lines; keep SKILL.md under %d lines and move details into references, scripts, or assets", lineCount, MaximumSkillDocumentLines)
	}
	return nil
}

func skillDocumentLineCount(content string) int {
	if content == "" {
		return 0
	}
	lineCount := strings.Count(content, "\n")
	if !strings.HasSuffix(content, "\n") {
		lineCount++
	}
	return lineCount
}
