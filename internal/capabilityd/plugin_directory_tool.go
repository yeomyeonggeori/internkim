package capabilityd

import (
	"context"
	"encoding/json"
	"log"
	"strings"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
	"github.com/yeomyeonggeori/internkim/internal/externalplugin"
	"github.com/yeomyeonggeori/internkim/pkg/capabilityprotocol"
)

const pluginDirectoryListToolName = "plugin_directory_list"

type pluginDirectoryListInput struct {
	Repository string `json:"repository"`
}

type pluginDirectoryListing struct {
	Repository string         `json:"repository"`
	Commit     string         `json:"commit"`
	Count      int            `json:"count"`
	Plugins    []listedPlugin `json:"plugins"`
}

type listedPlugin struct {
	Name             string  `json:"name"`
	DisplayName      *string `json:"displayName"`
	Description      *string `json:"description"`
	Version          string  `json:"version"`
	Path             string  `json:"path"`
	InstalledVersion *string `json:"installedVersion"`
}

func (service Service) invokePluginDirectoryListTool(ctx context.Context, request capabilities.ToolInvokeRequest) (capabilities.ToolInvokeResponse, error) {
	var input pluginDirectoryListInput
	if errorValue := json.Unmarshal(request.Input, &input); errorValue != nil {
		return capabilityInvalidInputResponse(request.ToolName, errorValue), nil
	}
	repository := firstNonEmpty(strings.TrimSpace(input.Repository), service.Configuration.WithDefaults().PluginDirectoryRepository)
	commit, _, refusal := service.commitToInstall(ctx, request.ToolName, repository, "", "")
	if refusal != nil {
		return *refusal, nil
	}
	directory, errorValue := service.fetcherOfPlugins().ListDirectory(ctx, repository, commit)
	if errorValue != nil {
		return service.pluginReadFailure(request.ToolName, "directory_unreadable", errorValue), nil
	}
	for _, reason := range directory.Unreadable {
		log.Printf("tool.plugin.directory_entry_unreadable: repository=%s commit=%s %s", repository, commit, reason)
	}
	installed, errorValue := service.installedPlugins(ctx, request)
	if errorValue != nil {
		return pluginFailure(request.ToolName, "plugin_list_failed", errorValue), nil
	}
	result, errorValue := json.Marshal(directoryListingOf(repository, commit, directory.Entries, installed))
	if errorValue != nil {
		return capabilities.ToolInvokeResponse{}, errorValue
	}
	return capabilitySuccessResponseFrom(request.ToolName, "ok", result, capabilityResponseOrigin{Provider: pluginProvider, SelectedBackend: capabilityprotocol.LLMBackendDevice})
}

func directoryListingOf(repository string, commit string, entries []externalplugin.DirectoryEntry, installed []installedPlugin) pluginDirectoryListing {
	plugins := make([]listedPlugin, 0, len(entries))
	for _, entry := range entries {
		plugins = append(plugins, listedPlugin{
			Name:             entry.Name,
			DisplayName:      textOrNull(entry.DisplayName),
			Description:      textOrNull(entry.Description),
			Version:          entry.Version,
			Path:             entry.Path,
			InstalledVersion: installedVersionOf(entry.Name, installed),
		})
	}
	return pluginDirectoryListing{Repository: repository, Commit: commit, Count: len(plugins), Plugins: plugins}
}

func installedVersionOf(name string, installed []installedPlugin) *string {
	for _, plugin := range installed {
		if plugin.Name == name {
			version := plugin.Version
			return &version
		}
	}
	return nil
}

func textOrNull(text string) *string {
	if text == "" {
		return nil
	}
	return &text
}
