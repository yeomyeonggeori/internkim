package externalplugin

import "github.com/yeomyeonggeori/internkim/internal/blueclawworkspace"

type Plugin struct {
	Name    string
	Version string
	Servers []Server
	Skills  []string
}

func ReadPlugin(pluginPath string) (Plugin, error) {
	manifest, errorValue := blueclawworkspace.ReadPluginManifest(pluginPath)
	if errorValue != nil {
		return Plugin{}, errorValue
	}
	servers, errorValue := ReadServers(pluginPath, manifest.Schema)
	if errorValue != nil {
		return Plugin{}, errorValue
	}
	skills, errorValue := ReadSkillNames(pluginPath)
	if errorValue != nil {
		return Plugin{}, errorValue
	}
	return Plugin{Name: manifest.Name, Version: manifest.Version, Servers: servers, Skills: skills}, nil
}
