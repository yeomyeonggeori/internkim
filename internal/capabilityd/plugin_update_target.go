package capabilityd

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
	"github.com/yeomyeonggeori/internkim/internal/externalplugin"
)

type installedPlugin struct {
	PluginID      string          `json:"pluginID"`
	Name          string          `json:"name"`
	Repository    string          `json:"repository"`
	Commit        string          `json:"commit"`
	Path          string          `json:"path"`
	Version       string          `json:"version"`
	AcceptedTools []installedTool `json:"acceptedTools"`
}

type installedTool struct {
	Server         string `json:"server"`
	Tool           string `json:"tool"`
	ForcedApproval bool   `json:"forcedApproval"`
}

func (plugin installedPlugin) hintIdentifiers() []string {
	return []string{plugin.PluginID, plugin.Name}
}

func (plugin installedPlugin) hintRank(string) int { return 0 }

func (plugin installedPlugin) hintNearness(hint string) float64 {
	return typoNearness(normalizedHintValue(hint), normalizedHintValue(plugin.Name))
}

func (service Service) pluginUpdateRequestOf(ctx context.Context, request capabilities.ToolInvokeRequest) (pluginRequest, *capabilities.ToolInvokeResponse) {
	var input pluginUpdateInput
	if errorValue := json.Unmarshal(request.Input, &input); errorValue != nil {
		refusal := capabilityInvalidInputResponse(request.ToolName, errorValue)
		return pluginRequest{}, &refusal
	}
	plugins, errorValue := service.installedPlugins(ctx, request)
	if errorValue != nil {
		refusal := pluginFailure(request.ToolName, "plugin_list_failed", errorValue)
		return pluginRequest{}, &refusal
	}
	plugin, refusal := pluginNamedBy(request.ToolName, input.PluginHint, plugins)
	if refusal != nil {
		return pluginRequest{}, refusal
	}
	commit, reference, refusal := service.commitToMoveTo(ctx, request.ToolName, plugin, strings.TrimSpace(input.Commit), strings.TrimSpace(input.Reference))
	if refusal != nil {
		return pluginRequest{}, refusal
	}
	return pluginRequest{
		source:              externalplugin.Source{Repository: plugin.Repository, Commit: commit, Path: plugin.Path},
		reference:           reference,
		acceptedTools:       input.AcceptedTools,
		forcedApprovalTools: input.ForcedApprovalTools,
		installed:           &plugin,
	}, nil
}

func (service Service) commitToMoveTo(ctx context.Context, toolName string, plugin installedPlugin, commit string, reference string) (string, string, *capabilities.ToolInvokeResponse) {
	if commit == "" && reference == "" {
		return plugin.Commit, "", nil
	}
	return service.commitToInstall(ctx, toolName, plugin.Repository, commit, reference)
}

func (service Service) installedPlugins(ctx context.Context, request capabilities.ToolInvokeRequest) ([]installedPlugin, error) {
	answer, status, errorValue := service.askTheRecord(ctx, pluginListToolName, "invoke", requestOfTool(request, pluginListToolName, json.RawMessage("{}")))
	if errorValue != nil {
		return nil, errorValue
	}
	if status >= http.StatusBadRequest {
		return nil, fmt.Errorf("%s answered %d: %s", pluginListToolName, status, answer)
	}
	var listed struct {
		Result struct {
			Plugins []installedPlugin `json:"plugins"`
		} `json:"result"`
	}
	if errorValue := json.Unmarshal(answer, &listed); errorValue != nil {
		return nil, errorValue
	}
	return listed.Result.Plugins, nil
}

func pluginNamedBy(toolName string, pluginHint string, plugins []installedPlugin) (installedPlugin, *capabilities.ToolInvokeResponse) {
	resolution := resolveHint(pluginHint, plugins, nil)
	var refusal capabilities.ToolInvokeResponse
	switch resolution.Outcome {
	case hintResolved:
		return resolution.Match, nil
	case hintApproximate:
		refusal = capabilitydFailureResponse(toolName, "interaction_required", "target_resolution", fmt.Sprintf(
			"no plugin is called %q; the nearest are %s. Ask whether one of them was meant, offering \"none of these\" as a choice.", pluginHint, pluginNames(resolution.Candidates)))
	default:
		refusal = capabilitydFailureResponse(toolName, "plugin_not_found", "target_resolution", fmt.Sprintf(
			"no plugin is called %q; the company has installed %s", pluginHint, pluginNames(plugins)))
	}
	return installedPlugin{}, &refusal
}

func pluginNames(plugins []installedPlugin) string {
	names := make([]string, 0, len(plugins))
	for _, plugin := range plugins {
		names = append(names, plugin.Name+" ("+plugin.PluginID+")")
	}
	return listedOrNone(names)
}
