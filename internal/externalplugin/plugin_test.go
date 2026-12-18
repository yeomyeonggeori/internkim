package externalplugin

import (
	"strings"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/blueclawworkspace"
)

func manifestNamingSetupSkill(setupSkill string) string {
	return `{"$schema":"` + blueclawworkspace.PluginSchemaWithServerExtensionsURL + `","name":"scripted","version":"1.0.0","extensions":{"` + ExtensionNamespace + `":{"setupSkill":"` + setupSkill + `"}}}`
}

func TestASetupSkillThePluginLacksRefusesTheInstall(t *testing.T) {
	pluginPath := pluginDirectory(t, map[string]string{
		PluginManifestFileName:  manifestNamingSetupSkill("welcome"),
		"skills/setup/SKILL.md": "---\nname: setup\n---\n",
	})
	_, errorValue := ReadPlugin(pluginPath)
	if errorValue == nil || !strings.Contains(errorValue.Error(), `setup skill "welcome"`) || !strings.Contains(errorValue.Error(), "skills are setup") {
		t.Fatalf("error = %v", errorValue)
	}
}

func TestASetupSkillThePluginHasIsReadFromItsManifest(t *testing.T) {
	pluginPath := pluginDirectory(t, map[string]string{
		PluginManifestFileName:  manifestNamingSetupSkill("setup"),
		"skills/setup/SKILL.md": "---\nname: setup\n---\n",
	})
	plugin, errorValue := ReadPlugin(pluginPath)
	if errorValue != nil || plugin.SetupSkill != "setup" {
		t.Fatalf("plugin = %+v, error = %v", plugin, errorValue)
	}
}
