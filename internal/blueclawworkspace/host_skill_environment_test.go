package blueclawworkspace

import (
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/runtime/blueclaw"
)

// A skill's packages are declared once, in its own scripts/requirements.txt,
// and the install step prepares them from there. A list copied into this
// repository drifts from the plugin without anything failing: the device's
// rootfs once carried one that named packages no skill used and missed two
// that one did. The conversion environment is capabilityd's own and no skill
// runs in it.
func TestOnlyThePluginDeclaresTheSkillsPackages(t *testing.T) {
	conversionLock := filepath.Join("assets", "document-conversion")
	tracked, errorValue := exec.Command("git", "-C", filepath.Join("..", ".."), "ls-files").Output()
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	for _, relativePath := range strings.Split(strings.TrimSpace(string(tracked)), "\n") {
		if isRequirementsList(filepath.Base(relativePath)) && filepath.Dir(relativePath) != conversionLock {
			t.Errorf("%s lists Python packages outside the plugin; a skill declares its own in scripts/requirements.txt and `internkim %s` prepares it from there",
				relativePath, blueclaw.SkillPreparationVerb)
		}
	}
}

func isRequirementsList(fileName string) bool {
	extension := filepath.Ext(fileName)
	if extension != ".txt" && extension != ".in" {
		return false
	}
	return strings.HasSuffix(strings.TrimSuffix(fileName, extension), "requirements")
}
