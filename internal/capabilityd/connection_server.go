package capabilityd

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

type connectableServer struct {
	installedServer
	Plugin string
}

type namedServer struct {
	Plugin string
	Name   string
}

func (server namedServer) hintIdentifiers() []string {
	return []string{server.Name}
}

func (server namedServer) hintRank(string) int { return 0 }

func (server namedServer) hintNearness(hint string) float64 {
	return typoNearness(normalizedHintValue(hint), normalizedHintValue(server.Name))
}

func (server connectableServer) authorizationParameters() map[string]string {
	parameters := make(map[string]string, len(server.AuthorizationParameters))
	for _, parameter := range server.AuthorizationParameters {
		parameters[parameter.Name] = parameter.Value
	}
	return parameters
}

func (service Service) connectableServerNamedBy(ctx context.Context, request capabilities.ToolInvokeRequest, serverHint string) (connectableServer, *capabilities.ToolInvokeResponse) {
	servers, errorValue := service.installedServerNames(ctx, request)
	if errorValue != nil {
		return connectableServer{}, connectionRefusal(request.ToolName, "plugin_list_failed", errorValue)
	}
	resolution := resolveHint(serverHint, servers, nil)
	switch resolution.Outcome {
	case hintResolved:
		return service.connectableServerOf(ctx, request, resolution.Match)
	case hintApproximate:
		return connectableServer{}, connectionRefusal(request.ToolName, "interaction_required", fmt.Errorf(
			"no installed plugin has a server called %q; the nearest are %s. Ask whether one of them was meant, offering \"none of these\" as a choice", serverHint, serverNames(resolution.Candidates)))
	}
	return connectableServer{}, connectionRefusal(request.ToolName, "server_not_found", fmt.Errorf(
		"no installed plugin has a server called %q; the company's plugins have %s", serverHint, serverNames(servers)))
}

func (service Service) connectableServerOf(ctx context.Context, request capabilities.ToolInvokeRequest, named namedServer) (connectableServer, *capabilities.ToolInvokeResponse) {
	installed, errorValue := service.installedExternalServer(ctx, externalServerCaller{server: named.Name, requesterEmail: requesterKeyOf(request.Context)})
	if errors.Is(errorValue, errServerNotInstalled) {
		return connectableServer{}, connectionRefusal(request.ToolName, "server_not_found", fmt.Errorf("no installed plugin has a server called %q any longer", named.Name))
	}
	if errorValue != nil {
		return connectableServer{}, connectionRefusal(request.ToolName, "server_unreadable", errorValue)
	}
	if installed.Server.Authorization == nil {
		return connectableServer{}, connectionRefusal(request.ToolName, "nothing_to_connect", fmt.Errorf("%s asks no one to sign in, so there is no account to connect to it", named.Name))
	}
	return connectableServer{installedServer: installed.Server, Plugin: installed.Plugin}, nil
}

func (service Service) installedServerNames(ctx context.Context, request capabilities.ToolInvokeRequest) ([]namedServer, error) {
	answer, status, errorValue := service.askTheRecord(ctx, pluginListToolName, "invoke", requestOfTool(request, pluginListToolName, json.RawMessage("{}")))
	if errorValue != nil {
		return nil, errorValue
	}
	if status >= http.StatusBadRequest {
		return nil, fmt.Errorf("%s answered %d: %s", pluginListToolName, status, answer)
	}
	var listed struct {
		Result struct {
			Plugins []struct {
				Name    string `json:"name"`
				Servers []struct {
					Name string `json:"name"`
				} `json:"servers"`
			} `json:"plugins"`
		} `json:"result"`
	}
	if errorValue := json.Unmarshal(answer, &listed); errorValue != nil {
		return nil, errorValue
	}
	servers := []namedServer{}
	for _, plugin := range listed.Result.Plugins {
		for _, server := range plugin.Servers {
			servers = append(servers, namedServer{Plugin: plugin.Name, Name: server.Name})
		}
	}
	return servers, nil
}

func serverNames(servers []namedServer) string {
	names := make([]string, 0, len(servers))
	for _, server := range servers {
		names = append(names, server.Name+" (plugin "+server.Plugin+")")
	}
	return listedOrNone(names)
}
