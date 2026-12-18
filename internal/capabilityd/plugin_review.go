package capabilityd

import (
	"encoding/json"
	"fmt"
	"maps"
	"slices"
	"strings"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
	"github.com/yeomyeonggeori/internkim/internal/externalplugin"
	"github.com/yeomyeonggeori/internkim/pkg/capabilityprotocol"
)

const shownCommitLength = 12

type pluginSetInput struct {
	Name          string            `json:"name"`
	Version       string            `json:"version,omitempty"`
	Repository    string            `json:"repository"`
	Commit        string            `json:"commit"`
	Path          string            `json:"path,omitempty"`
	Servers       []pluginSetServer `json:"servers"`
	AcceptedTools []pluginSetTool   `json:"acceptedTools"`
	Skills        []string          `json:"skills"`
}

type pluginSetServer struct {
	Name                    string                   `json:"name"`
	URL                     string                   `json:"url"`
	Scopes                  []string                 `json:"scopes"`
	AuthorizationParameters []authorizationParameter `json:"authorizationParameters,omitempty"`
	Authorization           *pluginSetAuthorization  `json:"authorization,omitempty"`
}

type authorizationParameter struct {
	Name  string `json:"name"`
	Value string `json:"value"`
}

type pluginSetAuthorization struct {
	Issuer                string `json:"issuer"`
	AuthorizationEndpoint string `json:"authorizationEndpoint"`
	TokenEndpoint         string `json:"tokenEndpoint"`
	RevocationEndpoint    string `json:"revocationEndpoint,omitempty"`
	ClientSource          string `json:"clientSource"`
}

type pluginSetTool struct {
	Server                  string `json:"server"`
	Tool                    string `json:"tool"`
	DescriptorJSON          string `json:"descriptorJSON"`
	OriginalInputSchemaJSON string `json:"originalInputSchemaJSON"`
	ForcedApproval          bool   `json:"forcedApproval"`
}

type toolNotAccepted struct {
	Name            string `json:"name"`
	SideEffectClass string `json:"sideEffectClass"`
}

type missingClient struct {
	Server            string `json:"server"`
	TokenEndpointHost string `json:"tokenEndpointHost"`
	RedirectURI       string `json:"redirectURI"`
}

func (installation pluginInstallation) title() string {
	commit := installation.source.Commit
	if len(commit) > shownCommitLength {
		commit = commit[:shownCommitLength]
	}
	return fmt.Sprintf("%s %s from %s at %s", installation.plugin.Name, installation.plugin.Version, installation.source.Repository, commit)
}

func (installation pluginInstallation) review(appURL string) string {
	lines := []string{installation.commitReview()}
	for _, server := range installation.offered {
		lines = append(lines, installation.serverReview(server, appURL)...)
	}
	if len(installation.unlisted) > 0 {
		lines = append(lines, "named but listed by no server, so left out: "+strings.Join(installation.unlisted, ", "))
	}
	lines = append(lines, "skills: "+listedOrNone(installation.plugin.Skills))
	return strings.Join(lines, "\n")
}

func (installation pluginInstallation) commitReview() string {
	if installation.reference == "" {
		return "commit: " + installation.source.Commit
	}
	return "commit: " + installation.source.Commit + ", where " + installation.reference + " points now"
}

func (installation pluginInstallation) serverReview(server externalplugin.OfferedServer, appURL string) []string {
	lines := []string{
		"server " + server.Server.Name + " at " + server.Server.URL,
		"  sign-in: " + installation.signInReview(server, appURL),
		"  scopes: " + listedOrNone(server.Scopes),
	}
	if parameters := server.Server.OAuth.AuthorizationParameters; len(parameters) > 0 {
		lines = append(lines, "  authorization parameters: "+listedOrNone(namedValues(parameters)))
	}
	accepted, notAccepted, refused := []string{}, []string{}, []string{}
	for _, tool := range server.Tools {
		switch {
		case tool.Refusal != "":
			refused = append(refused, tool.Name+" ("+tool.Refusal+")")
		case installation.accepts(tool.Name):
			accepted = append(accepted, tool.Name+" ("+installation.approvalOf(tool)+")")
		default:
			notAccepted = append(notAccepted, tool.Name+" ("+tool.SideEffectClass+")")
		}
	}
	lines = append(lines, "  accepted: "+listedOrNone(accepted), "  not accepted: "+listedOrNone(notAccepted))
	if len(refused) > 0 {
		lines = append(lines, "  cannot be accepted: "+strings.Join(refused, "; "))
	}
	for _, tool := range installation.accepted {
		if tool.Server == server.Server.Name && len(tool.Adaptations) > 0 {
			lines = append(lines, "  schema of "+tool.Descriptor.Name+" adapted: "+strings.Join(tool.Adaptations, "; "))
		}
	}
	return lines
}

func (installation pluginInstallation) signInReview(server externalplugin.OfferedServer, appURL string) string {
	if server.Authorization == nil {
		return "none; the server asks no one to sign in"
	}
	client := installation.clients[server.Server.Name]
	switch {
	case client.source == clientSourceMetadataDocument:
		return server.Authorization.Issuer + ", which reads the company's client document " + externalplugin.ClientMetadataDocumentAddress(appURL)
	case client.isKept:
		return server.Authorization.Issuer + ", with the client the company keeps for " + client.bindingTarget
	case client.needsRegistration:
		return server.Authorization.Issuer + ", where the company's computer registers a client and keeps it for " + client.bindingTarget
	default:
		return server.Authorization.Issuer + ", which needs a client an administrator enters for " + client.bindingTarget
	}
}

func (installation pluginInstallation) accepts(toolName string) bool {
	for _, tool := range installation.accepted {
		if tool.Descriptor.Name == toolName {
			return true
		}
	}
	return false
}

func (installation pluginInstallation) approvalOf(offered externalplugin.OfferedTool) string {
	for _, tool := range installation.accepted {
		if tool.Descriptor.Name == offered.Name && tool.Descriptor.RequiresApproval {
			return offered.SideEffectClass + ", asks first"
		}
	}
	return offered.SideEffectClass + ", never asks"
}

func recordedParameters(values map[string]string) []authorizationParameter {
	if len(values) == 0 {
		return nil
	}
	parameters := make([]authorizationParameter, 0, len(values))
	for _, name := range slices.Sorted(maps.Keys(values)) {
		parameters = append(parameters, authorizationParameter{Name: name, Value: values[name]})
	}
	return parameters
}

func namedValues(values map[string]string) []string {
	named := make([]string, 0, len(values))
	for _, name := range slices.Sorted(maps.Keys(values)) {
		named = append(named, name+"="+values[name])
	}
	return named
}

func listedOrNone(values []string) string {
	if len(values) == 0 {
		return "none"
	}
	return strings.Join(values, ", ")
}

func (installation pluginInstallation) recordInput() pluginSetInput {
	input := pluginSetInput{
		Name:          installation.plugin.Name,
		Version:       installation.plugin.Version,
		Repository:    installation.source.Repository,
		Commit:        installation.source.Commit,
		Path:          installation.source.Path,
		Servers:       make([]pluginSetServer, 0, len(installation.offered)),
		AcceptedTools: make([]pluginSetTool, 0, len(installation.accepted)),
		Skills:        installation.plugin.Skills,
	}
	for _, server := range installation.offered {
		input.Servers = append(input.Servers, installation.recordedServer(server))
	}
	for _, tool := range installation.accepted {
		descriptor, _ := json.Marshal(tool.Descriptor)
		input.AcceptedTools = append(input.AcceptedTools, pluginSetTool{
			Server:                  tool.Server,
			Tool:                    tool.Tool,
			DescriptorJSON:          string(descriptor),
			OriginalInputSchemaJSON: string(tool.OriginalInputSchema),
			ForcedApproval:          tool.ForcedApproval,
		})
	}
	return input
}

func (installation pluginInstallation) recordedServer(server externalplugin.OfferedServer) pluginSetServer {
	recorded := pluginSetServer{
		Name:                    server.Server.Name,
		URL:                     server.Server.URL,
		Scopes:                  append([]string{}, server.Scopes...),
		AuthorizationParameters: recordedParameters(server.Server.OAuth.AuthorizationParameters),
	}
	if server.Authorization == nil {
		return recorded
	}
	recorded.Authorization = &pluginSetAuthorization{
		Issuer:                server.Authorization.Issuer,
		AuthorizationEndpoint: server.Authorization.AuthorizationEndpoint,
		TokenEndpoint:         server.Authorization.TokenEndpoint,
		RevocationEndpoint:    server.Authorization.RevocationEndpoint,
		ClientSource:          installation.clients[server.Server.Name].source,
	}
	return recorded
}

func (installation pluginInstallation) recordAdaptations() {
	for _, tool := range installation.accepted {
		for _, adaptation := range tool.Adaptations {
			logPluginEvent("schema_adapted", installation.plugin.Name, fmt.Sprintf("tool=%s adaptation=%q", tool.Descriptor.Name, adaptation))
		}
	}
}

func (installation pluginInstallation) answer(toolName string, recordAnswer json.RawMessage, appURL string) (capabilities.ToolInvokeResponse, error) {
	var answered struct {
		Result map[string]any `json:"result"`
	}
	if errorValue := json.Unmarshal(recordAnswer, &answered); errorValue != nil {
		return capabilities.ToolInvokeResponse{}, errorValue
	}
	answered.Result["toolsNotAccepted"] = installation.toolsNotAccepted()
	answered.Result["clientMissing"] = installation.missingClients(appURL)
	if installation.plugin.SetupSkill != "" {
		answered.Result["setupSkill"] = externalplugin.SkillSearchName(installation.plugin.Name, installation.plugin.SetupSkill)
	}
	result, errorValue := json.Marshal(answered.Result)
	if errorValue != nil {
		return capabilities.ToolInvokeResponse{}, errorValue
	}
	return capabilitySuccessResponseFrom(toolName, "ok", result, capabilityResponseOrigin{Provider: pluginProvider, SelectedBackend: capabilityprotocol.LLMBackendDevice})
}

func (installation pluginInstallation) toolsNotAccepted() []toolNotAccepted {
	notAccepted := []toolNotAccepted{}
	for _, server := range installation.offered {
		for _, tool := range server.Tools {
			if tool.Refusal == "" && !installation.accepts(tool.Name) {
				notAccepted = append(notAccepted, toolNotAccepted{Name: tool.Name, SideEffectClass: tool.SideEffectClass})
			}
		}
	}
	return notAccepted
}

func (installation pluginInstallation) missingClients(appURL string) []missingClient {
	missing := []missingClient{}
	for _, server := range installation.offered {
		client, isProtected := installation.clients[server.Server.Name]
		if !isProtected || client.source != clientSourceEntered || client.isKept {
			continue
		}
		missing = append(missing, missingClient{
			Server:            server.Server.Name,
			TokenEndpointHost: client.bindingTarget,
			RedirectURI:       externalplugin.RedirectAddress(appURL),
		})
	}
	return missing
}
