package externalplugin

import (
	"reflect"
	"testing"
)

func TestASkillsToolReferencesAreReadFromItsFrontmatter(t *testing.T) {
	pluginPath := pluginDirectory(t, map[string]string{
		"skills/meeting/SKILL.md": "---\nname: meeting\ndescription: Book a meeting: with a link.\nmetadata:\n  " + SkillToolReferencesKey + ": \"calendar__create_event secret_list\"\n---\n\n# Meeting\n\n---\n",
		"skills/listed/SKILL.md":  "---\nname: listed\nmetadata:\n  " + SkillToolReferencesKey + ":\n    - calendar__list_events\n---\n",
		"skills/plain/SKILL.md":   "# No frontmatter\n",
	})
	skills, errorValue := ReadSkills(pluginPath)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	expected := []Skill{
		{Name: "listed", ToolReferences: []string{"calendar__list_events"}},
		{Name: "meeting", ToolReferences: []string{"calendar__create_event", "secret_list"}},
		{Name: "plain", ToolReferences: []string{}},
	}
	if !reflect.DeepEqual(skills, expected) {
		t.Fatalf("skills = %+v", skills)
	}
}

func TestOnlyTheToolsOfThePluginsOwnServersAreItsNamedTools(t *testing.T) {
	skills := []Skill{
		{Name: "meeting", ToolReferences: []string{"calendar__create_event", "secret_list", "elsewhere__send"}},
		{Name: "setup", ToolReferences: []string{"calendar__create_event", "calendar__list_events"}},
	}
	named := ExternalToolsNamed(skills, []Server{{Name: "calendar"}})
	if !reflect.DeepEqual(named, []string{"calendar__create_event", "calendar__list_events"}) {
		t.Fatalf("named = %v", named)
	}
}
