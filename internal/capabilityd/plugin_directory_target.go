package capabilityd

import (
	"context"
	"fmt"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
	"github.com/yeomyeonggeori/internkim/internal/externalplugin"
)

type directoryPlugin struct {
	entry externalplugin.DirectoryEntry
}

func (plugin directoryPlugin) hintIdentifiers() []string {
	return []string{plugin.entry.Name}
}

func (plugin directoryPlugin) hintRank(hint string) int {
	if plugin.entry.DisplayName != "" && normalizedHintValue(hint) == normalizedHintValue(plugin.entry.DisplayName) {
		return 1
	}
	return 0
}

func (plugin directoryPlugin) hintNearness(hint string) float64 {
	normalizedHint := normalizedHintValue(hint)
	return max(
		typoNearness(normalizedHint, normalizedHintValue(plugin.entry.Name)),
		typoNearness(normalizedHint, normalizedHintValue(plugin.entry.DisplayName)),
	)
}

func (plugin directoryPlugin) described() string {
	named := plugin.entry.Name
	if plugin.entry.DisplayName != "" {
		named += " (" + plugin.entry.DisplayName + ")"
	}
	if plugin.entry.Description == "" {
		return named
	}
	return named + ": " + plugin.entry.Description
}

func (service Service) directoryPluginNamedBy(ctx context.Context, toolName string, source externalplugin.Source, pluginHint string) (externalplugin.DirectoryEntry, *capabilities.ToolInvokeResponse) {
	directory, errorValue := service.fetcherOfPlugins().ListDirectory(ctx, source.Repository, source.Commit)
	if errorValue != nil {
		refusal := service.pluginReadFailure(toolName, "directory_unreadable", errorValue)
		return externalplugin.DirectoryEntry{}, &refusal
	}
	plugins := make([]directoryPlugin, 0, len(directory.Entries))
	for _, entry := range directory.Entries {
		plugins = append(plugins, directoryPlugin{entry: entry})
	}
	resolution := resolveHint(pluginHint, plugins, nil)
	if resolution.Outcome == hintResolved {
		return resolution.Match.entry, nil
	}
	refusal := pluginHintRefusal(toolName, pluginHint, resolution.Outcome, describedPlugins(resolution.Candidates), "the directory at "+source.Repository+" offers "+describedPlugins(plugins))
	return externalplugin.DirectoryEntry{}, &refusal
}

func describedPlugins(plugins []directoryPlugin) string {
	described := make([]string, 0, len(plugins))
	for _, plugin := range plugins {
		described = append(described, plugin.described())
	}
	return listedOrNone(described)
}

func pluginHintRefusal(toolName string, pluginHint string, outcome hintOutcome, candidates string, everyPlugin string) capabilities.ToolInvokeResponse {
	switch outcome {
	case hintAmbiguous:
		return capabilitydFailureResponse(toolName, "interaction_required", "target_resolution", fmt.Sprintf(
			"%q names more than one plugin: %s. Ask which one was meant.", pluginHint, candidates))
	case hintApproximate:
		return capabilitydFailureResponse(toolName, "interaction_required", "target_resolution", fmt.Sprintf(
			"no plugin is called %q; the nearest are %s. Ask whether one of them was meant, offering \"none of these\" as a choice.", pluginHint, candidates))
	default:
		return capabilitydFailureResponse(toolName, "plugin_not_found", "target_resolution", fmt.Sprintf(
			"no plugin is called %q; %s", pluginHint, everyPlugin))
	}
}
