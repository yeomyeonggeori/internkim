package capabilityd

import (
	"slices"

	"github.com/yeomyeonggeori/internkim/internal/externalplugin"
)

func (request pluginRequest) acceptanceOf(plugin externalplugin.Plugin, offered []externalplugin.OfferedServer) (externalplugin.Acceptance, []string) {
	if request.acceptedTools != nil {
		return externalplugin.Acceptance{ToolNames: *request.acceptedTools, ForcedApprovalToolNames: valueOrNone(request.forcedApprovalTools)}, nil
	}
	accepted, unlisted := externalplugin.AcceptableAmong(offered, request.defaultToolNames(plugin, offered))
	return externalplugin.Acceptance{ToolNames: accepted, ForcedApprovalToolNames: request.defaultForcedApproval(accepted)}, unlisted
}

func (request pluginRequest) defaultToolNames(plugin externalplugin.Plugin, offered []externalplugin.OfferedServer) []string {
	if request.installed != nil {
		return unionOf(request.installed.acceptedToolNames(), plugin.NamedTools)
	}
	if len(plugin.NamedTools) == 0 {
		return externalplugin.AcceptableToolNames(offered)
	}
	return plugin.NamedTools
}

func (request pluginRequest) defaultForcedApproval(accepted []string) []string {
	if request.forcedApprovalTools != nil || request.installed == nil {
		return valueOrNone(request.forcedApprovalTools)
	}
	kept := []string{}
	for _, name := range request.installed.forcedApprovalToolNames() {
		if slices.Contains(accepted, name) {
			kept = append(kept, name)
		}
	}
	return kept
}

func (plugin installedPlugin) acceptedToolNames() []string {
	names := make([]string, 0, len(plugin.AcceptedTools))
	for _, tool := range plugin.AcceptedTools {
		names = append(names, externalplugin.ToolName(tool.Server, tool.Tool))
	}
	return names
}

func (plugin installedPlugin) forcedApprovalToolNames() []string {
	names := []string{}
	for _, tool := range plugin.AcceptedTools {
		if tool.ForcedApproval {
			names = append(names, externalplugin.ToolName(tool.Server, tool.Tool))
		}
	}
	return names
}

func unionOf(first []string, second []string) []string {
	union := slices.Clone(first)
	for _, value := range second {
		if !slices.Contains(union, value) {
			union = append(union, value)
		}
	}
	return union
}

func valueOrNone(values *[]string) []string {
	if values == nil {
		return nil
	}
	return *values
}
