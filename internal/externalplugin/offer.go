package externalplugin

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"slices"
	"strings"

	"github.com/yeomyeonggeori/internkim/pkg/capabilityprotocol"
)

type OfferedServer struct {
	Server        Server
	Scopes        []string
	Authorization *Authorization
	Tools         []OfferedTool
}

type OfferedTool struct {
	Name               string
	Tool               Tool
	SideEffectClass    string
	AdaptedInputSchema json.RawMessage
	Adaptations        []string
	Refusal            string
}

type Acceptance struct {
	ToolNames               []string
	ForcedApprovalToolNames []string
}

type AcceptedTool struct {
	Server              string
	Tool                string
	Descriptor          capabilityprotocol.Descriptor
	OriginalInputSchema json.RawMessage
	ForcedApproval      bool
	Adaptations         []string
}

func Offer(ctx context.Context, httpClient *http.Client, servers []Server) ([]OfferedServer, error) {
	offered := make([]OfferedServer, 0, len(servers))
	for _, server := range servers {
		offeredServer, errorValue := offerServer(ctx, httpClient, server)
		if errorValue != nil {
			return nil, fmt.Errorf("server %s: %w", server.Name, errorValue)
		}
		offered = append(offered, offeredServer)
	}
	return offered, nil
}

func offerServer(ctx context.Context, httpClient *http.Client, server Server) (OfferedServer, error) {
	authorization, isProtected, errorValue := DiscoverAuthorization(ctx, httpClient, server.URL)
	if errorValue != nil {
		return OfferedServer{}, errorValue
	}
	tools, errorValue := ListTools(ctx, httpClient, server.URL)
	if errorValue != nil {
		return OfferedServer{}, errorValue
	}
	offered := OfferedServer{Server: server, Scopes: server.OAuth.Scopes, Tools: make([]OfferedTool, 0, len(tools))}
	if isProtected {
		offered.Authorization = &authorization
	}
	if len(offered.Scopes) == 0 && isProtected {
		offered.Scopes = authorization.ScopesSupported
	}
	for _, tool := range tools {
		offered.Tools = append(offered.Tools, offerTool(server.Name, tool))
	}
	return offered, nil
}

func offerTool(serverName string, tool Tool) OfferedTool {
	offered := OfferedTool{Name: ToolName(serverName, tool.Name), Tool: tool, SideEffectClass: SideEffectClassOf(tool.Annotations)}
	adapted, adaptations, errorValue := AdaptInputSchema(tool.InputSchema)
	if errorValue != nil {
		offered.Refusal = errorValue.Error()
		return offered
	}
	if _, errorValue := GenerateDescriptor(serverName, tool, adapted, false); errorValue != nil {
		offered.Refusal = errorValue.Error()
		return offered
	}
	offered.AdaptedInputSchema = adapted
	offered.Adaptations = adaptations
	return offered
}

func Accept(offered []OfferedServer, acceptance Acceptance) ([]AcceptedTool, error) {
	for _, name := range acceptance.ForcedApprovalToolNames {
		if !slices.Contains(acceptance.ToolNames, name) {
			return nil, fmt.Errorf("%s is to ask first but is not among the accepted tools", name)
		}
	}
	accepted := make([]AcceptedTool, 0, len(acceptance.ToolNames))
	for _, name := range acceptance.ToolNames {
		tool, errorValue := acceptTool(offered, name, slices.Contains(acceptance.ForcedApprovalToolNames, name))
		if errorValue != nil {
			return nil, errorValue
		}
		accepted = append(accepted, tool)
	}
	return accepted, nil
}

func acceptTool(offered []OfferedServer, name string, isForcedApproval bool) (AcceptedTool, error) {
	for _, server := range offered {
		for _, tool := range server.Tools {
			if tool.Name != name {
				continue
			}
			if tool.Refusal != "" {
				return AcceptedTool{}, fmt.Errorf("%s cannot be accepted: %s", name, tool.Refusal)
			}
			descriptor, errorValue := GenerateDescriptor(server.Server.Name, tool.Tool, tool.AdaptedInputSchema, isForcedApproval)
			if errorValue != nil {
				return AcceptedTool{}, errorValue
			}
			return AcceptedTool{
				Server:              server.Server.Name,
				Tool:                tool.Tool.Name,
				Descriptor:          descriptor,
				OriginalInputSchema: tool.Tool.InputSchema,
				ForcedApproval:      isForcedApproval,
				Adaptations:         tool.Adaptations,
			}, nil
		}
	}
	return AcceptedTool{}, fmt.Errorf("no server of the plugin lists %s; it lists %s", name, strings.Join(OfferedToolNames(offered), ", "))
}

func AcceptableToolNames(offered []OfferedServer) []string {
	acceptable, _ := AcceptableAmong(offered, OfferedToolNames(offered))
	return acceptable
}

func AcceptableAmong(offered []OfferedServer, names []string) ([]string, []string) {
	acceptable, unlisted := []string{}, []string{}
	for _, name := range names {
		tool, isListed := offeredTool(offered, name)
		switch {
		case !isListed:
			unlisted = append(unlisted, name)
		case tool.Refusal == "":
			acceptable = append(acceptable, name)
		}
	}
	return acceptable, unlisted
}

func offeredTool(offered []OfferedServer, name string) (OfferedTool, bool) {
	for _, server := range offered {
		for _, tool := range server.Tools {
			if tool.Name == name {
				return tool, true
			}
		}
	}
	return OfferedTool{}, false
}

func OfferedToolNames(offered []OfferedServer) []string {
	names := []string{}
	for _, server := range offered {
		for _, tool := range server.Tools {
			names = append(names, tool.Name)
		}
	}
	return names
}
