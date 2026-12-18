package externalplugin

import (
	"encoding/json"
	"fmt"
	"slices"
	"strings"

	"github.com/yeomyeonggeori/internkim/internal/blueclawworkspace"
)

const skillSearchNameSeparator = ":"

type Plugin struct {
	Name        string
	DisplayName string
	Description string
	Version     string
	Servers     []Server
	Skills      []string
	NamedTools  []string
	SetupSkill  string
}

type pluginExtension struct {
	SetupSkill string `json:"setupSkill"`
}

func ReadPlugin(pluginPath string) (Plugin, error) {
	manifest, errorValue := blueclawworkspace.ReadPluginManifest(pluginPath)
	if errorValue != nil {
		return Plugin{}, errorValue
	}
	if errorValue := CheckPluginName(manifest.Name); errorValue != nil {
		return Plugin{}, errorValue
	}
	servers, errorValue := ReadServers(pluginPath, manifest.Schema)
	if errorValue != nil {
		return Plugin{}, errorValue
	}
	skills, errorValue := ReadSkills(pluginPath)
	if errorValue != nil {
		return Plugin{}, errorValue
	}
	setupSkill, errorValue := setupSkillOf(manifest.Extensions, SkillNames(skills))
	if errorValue != nil {
		return Plugin{}, errorValue
	}
	return Plugin{
		Name:        manifest.Name,
		DisplayName: manifest.DisplayName,
		Description: manifest.Description,
		Version:     manifest.Version,
		Servers:     servers,
		Skills:      SkillNames(skills),
		NamedTools:  ExternalToolsNamed(skills, servers),
		SetupSkill:  setupSkill,
	}, nil
}

func CheckPluginName(name string) error {
	if isDirectoryName(name) {
		return nil
	}
	return fmt.Errorf("the plugin is called %q, and a plugin's name is its directory on the company's computer: lowercase letters, digits and single hyphens, at most 64", name)
}

func SkillSearchName(pluginName string, skillName string) string {
	return pluginName + skillSearchNameSeparator + skillName
}

func setupSkillOf(extensions map[string]json.RawMessage, skillNames []string) (string, error) {
	var extension pluginExtension
	if document, isPresent := extensions[ExtensionNamespace]; isPresent {
		if errorValue := decodeStrictly(document, &extension); errorValue != nil {
			return "", fmt.Errorf("plugin.json extensions[%q]: %w", ExtensionNamespace, errorValue)
		}
	}
	if extension.SetupSkill == "" || slices.Contains(skillNames, extension.SetupSkill) {
		return extension.SetupSkill, nil
	}
	return "", fmt.Errorf("plugin.json names setup skill %q, and the plugin's skills are %s", extension.SetupSkill, strings.Join(skillNames, ", "))
}
