package capabilityd

import (
	"encoding/json"
	"fmt"
	"maps"
	"net/url"
	"slices"
	"strings"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
	"github.com/yeomyeonggeori/internkim/internal/externalplugin"
	"github.com/yeomyeonggeori/internkim/pkg/capabilityprotocol"
)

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

const (
	signInNone                             = "none"
	signInWithTheCompanysClientDocument    = "with the company's client document"
	signInWithAClientTheCompanyKeeps       = "with a client the company keeps"
	signInWithAClientRegisteredNow         = "with a client the company's computer registers on install"
	signInWithTheSharedClient              = "with a client internkim shares with every company"
	signInWithAClientAnAdministratorEnters = "with a client an administrator must enter after install"
)

type pluginReviewFacts struct {
	Plugin                        string              `json:"plugin"`
	DisplayName                   string              `json:"displayName,omitempty"`
	Description                   string              `json:"description,omitempty"`
	Version                       string              `json:"version,omitempty"`
	Repository                    string              `json:"repository"`
	Servers                       []serverReviewFacts `json:"servers"`
	ToolsNamedButListedByNoServer []string            `json:"toolsNamedButListedByNoServer,omitempty"`
	Skills                        []string            `json:"skills"`
	SetupSkill                    string              `json:"setupSkill,omitempty"`
}

type serverReviewFacts struct {
	Server                    string   `json:"server"`
	SignIn                    string   `json:"signIn"`
	SignInHost                string   `json:"signInHost,omitempty"`
	Scopes                    []string `json:"scopes"`
	ToolsThatRunWithoutAsking []string `json:"toolsThatRunWithoutAsking"`
	ToolsThatAskEveryTime     []string `json:"toolsThatAskEveryTime"`
	ToolsNotAccepted          []string `json:"toolsNotAccepted"`
	ToolsThatCannotBeAccepted []string `json:"toolsThatCannotBeAccepted,omitempty"`
}

func (installation pluginInstallation) title() string {
	return strings.TrimSpace(firstNonEmpty(installation.plugin.DisplayName, installation.plugin.Name) + " " + installation.plugin.Version)
}

func (installation pluginInstallation) facts() pluginReviewFacts {
	servers := make([]serverReviewFacts, 0, len(installation.offered))
	for _, server := range installation.offered {
		servers = append(servers, installation.serverFacts(server))
	}
	return pluginReviewFacts{
		Plugin:                        installation.plugin.Name,
		DisplayName:                   installation.plugin.DisplayName,
		Description:                   installation.plugin.Description,
		Version:                       installation.plugin.Version,
		Repository:                    installation.source.Repository,
		Servers:                       servers,
		ToolsNamedButListedByNoServer: installation.unlisted,
		Skills:                        installation.plugin.Skills,
		SetupSkill:                    installation.plugin.SetupSkill,
	}
}

func (installation pluginInstallation) serverFacts(server externalplugin.OfferedServer) serverReviewFacts {
	facts := serverReviewFacts{
		Server:                    server.Server.Name,
		SignIn:                    installation.signInOf(server),
		Scopes:                    append([]string{}, server.Scopes...),
		ToolsThatRunWithoutAsking: []string{},
		ToolsThatAskEveryTime:     []string{},
		ToolsNotAccepted:          []string{},
	}
	if server.Authorization != nil {
		facts.SignInHost = hostOf(server.Authorization.Issuer)
	}
	for _, tool := range server.Tools {
		switch {
		case tool.Refusal != "":
			facts.ToolsThatCannotBeAccepted = append(facts.ToolsThatCannotBeAccepted, tool.Tool.Name+" ("+tool.Refusal+")")
		case !installation.accepts(tool.Name):
			facts.ToolsNotAccepted = append(facts.ToolsNotAccepted, tool.Tool.Name)
		case installation.asksFirst(tool.Name):
			facts.ToolsThatAskEveryTime = append(facts.ToolsThatAskEveryTime, tool.Tool.Name)
		default:
			facts.ToolsThatRunWithoutAsking = append(facts.ToolsThatRunWithoutAsking, tool.Tool.Name)
		}
	}
	return facts
}

func (installation pluginInstallation) signInOf(server externalplugin.OfferedServer) string {
	if server.Authorization == nil {
		return signInNone
	}
	client := installation.clients[server.Server.Name]
	switch {
	case client.source == clientSourceMetadataDocument:
		return signInWithTheCompanysClientDocument
	case client.isKept:
		return signInWithAClientTheCompanyKeeps
	case client.needsRegistration:
		return signInWithAClientRegisteredNow
	case client.isShared:
		return signInWithTheSharedClient
	default:
		return signInWithAClientAnAdministratorEnters
	}
}

func hostOf(address string) string {
	parsed, errorValue := url.Parse(address)
	if errorValue != nil || parsed.Hostname() == "" {
		return address
	}
	return parsed.Hostname()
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
		return signInNone
	}
	return server.Authorization.Issuer + ", " + installation.signInOf(server) + ": " + installation.clientAddress(server, appURL)
}

func (installation pluginInstallation) clientAddress(server externalplugin.OfferedServer, appURL string) string {
	client := installation.clients[server.Server.Name]
	if client.source == clientSourceMetadataDocument {
		return externalplugin.ClientMetadataDocumentAddress(appURL)
	}
	return client.bindingTarget
}

func (installation pluginInstallation) accepts(toolName string) bool {
	for _, tool := range installation.accepted {
		if tool.Descriptor.Name == toolName {
			return true
		}
	}
	return false
}

func (installation pluginInstallation) asksFirst(toolName string) bool {
	for _, tool := range installation.accepted {
		if tool.Descriptor.Name == toolName && tool.Descriptor.RequiresApproval {
			return true
		}
	}
	return false
}

func (installation pluginInstallation) approvalOf(offered externalplugin.OfferedTool) string {
	if installation.asksFirst(offered.Name) {
		return offered.SideEffectClass + ", asks first"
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
		if !isProtected || !client.mustBeEntered() {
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
