package externalplugin

import (
	"fmt"

	"github.com/yeomyeonggeori/internkim/internal/blueclawworkspace"
)

type Plugin struct {
	Name       string
	Version    string
	Servers    []Server
	Skills     []string
	NamedTools []string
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
	return Plugin{
		Name:       manifest.Name,
		Version:    manifest.Version,
		Servers:    servers,
		Skills:     SkillNames(skills),
		NamedTools: ExternalToolsNamed(skills, servers),
	}, nil
}

func CheckPluginName(name string) error {
	if isDirectoryName(name) {
		return nil
	}
	return fmt.Errorf("the plugin is called %q, and a plugin's name is its directory on the company's computer: lowercase letters, digits and single hyphens, at most 64", name)
}
