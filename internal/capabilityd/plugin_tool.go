package capabilityd

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"strings"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
	"github.com/yeomyeonggeori/internkim/internal/externalplugin"
)

const (
	pluginAddToolName    = "plugin_add"
	pluginUpdateToolName = "plugin_update"
	pluginSetToolName    = "plugin_set"
	pluginListToolName   = "plugin_list"
	secretListToolName   = "secret_list"
	pluginProvider       = "plugin"
	pluginCommitField    = "commit"
	pluginHTTPTimeout    = 30 * time.Second
	defaultFetchAccount  = "nobody"
)

const (
	clientSourceMetadataDocument = "metadata_document"
	clientSourceRegistered       = "registered"
	clientSourceEntered          = "entered"
)

type pluginFetcher interface {
	ResolveCommit(ctx context.Context, repository string, reference string) (string, error)
	Fetch(ctx context.Context, source externalplugin.Source) (externalplugin.Checkout, error)
	ListDirectory(ctx context.Context, repository string, commit string) (externalplugin.Directory, error)
}

type secretBinding struct {
	Kind   string
	Target string
}

type secretOwner struct {
	requesterEmail string
	isTheCompany   bool
}

type secretKeeper interface {
	Open(ctx context.Context, owner secretOwner, name string, binding secretBinding) (openedSecret, error)
	OpenBoundTo(ctx context.Context, owner secretOwner, binding secretBinding) (openedSecret, error)
	Keep(ctx context.Context, owner secretOwner, name string, binding secretBinding, plainFields map[string]string, secretFields map[string]string) error
	RefusalToKeep(ctx context.Context, owner secretOwner, name string) (string, error)
}

var errSecretNotKept = errors.New("no such secret is kept")

func theRequestersOwn(requesterEmail string) secretOwner {
	return secretOwner{requesterEmail: requesterEmail}
}

func theCompanysOwn(requesterEmail string) secretOwner {
	return secretOwner{requesterEmail: requesterEmail, isTheCompany: true}
}

type pluginAddInput struct {
	PluginHint          string    `json:"pluginHint"`
	Repository          string    `json:"repository"`
	Commit              string    `json:"commit"`
	Reference           string    `json:"reference"`
	Path                string    `json:"path"`
	AcceptedTools       *[]string `json:"acceptedTools"`
	ForcedApprovalTools *[]string `json:"forcedApprovalTools"`
}

type pluginUpdateInput struct {
	PluginHint          string    `json:"pluginHint"`
	Commit              string    `json:"commit"`
	Reference           string    `json:"reference"`
	AcceptedTools       *[]string `json:"acceptedTools"`
	ForcedApprovalTools *[]string `json:"forcedApprovalTools"`
}

type pluginRequest struct {
	source              externalplugin.Source
	reference           string
	acceptedTools       *[]string
	forcedApprovalTools *[]string
	installed           *installedPlugin
}

type pluginInstallation struct {
	source    externalplugin.Source
	reference string
	plugin    externalplugin.Plugin
	offered   []externalplugin.OfferedServer
	accepted  []externalplugin.AcceptedTool
	unlisted  []string
	clients   map[string]serverClient
}

type serverClient struct {
	source            string
	bindingTarget     string
	isKept            bool
	isShared          bool
	needsRegistration bool
	registration      string
}

func (service Service) invokePluginAddTool(ctx context.Context, request capabilities.ToolInvokeRequest) (capabilities.ToolInvokeResponse, error) {
	pluginRequest, refusal := service.pluginAddRequestOf(ctx, request)
	if refusal != nil {
		return *refusal, nil
	}
	return service.installPlugin(ctx, request, pluginRequest)
}

func (service Service) invokePluginUpdateTool(ctx context.Context, request capabilities.ToolInvokeRequest) (capabilities.ToolInvokeResponse, error) {
	pluginRequest, refusal := service.pluginUpdateRequestOf(ctx, request)
	if refusal != nil {
		return *refusal, nil
	}
	return service.installPlugin(ctx, request, pluginRequest)
}

func (service Service) resolvePluginAddTarget(ctx context.Context, request capabilities.ToolInvokeRequest) (capabilities.ToolInvokeResponse, error) {
	pluginRequest, refusal := service.pluginAddRequestOf(ctx, request)
	if refusal != nil {
		return *refusal, nil
	}
	return service.reviewPlugin(ctx, request, pluginRequest), nil
}

func (service Service) resolvePluginUpdateTarget(ctx context.Context, request capabilities.ToolInvokeRequest) (capabilities.ToolInvokeResponse, error) {
	pluginRequest, refusal := service.pluginUpdateRequestOf(ctx, request)
	if refusal != nil {
		return *refusal, nil
	}
	return service.reviewPlugin(ctx, request, pluginRequest), nil
}

func (service Service) pluginAddRequestOf(ctx context.Context, request capabilities.ToolInvokeRequest) (pluginRequest, *capabilities.ToolInvokeResponse) {
	var input pluginAddInput
	if errorValue := json.Unmarshal(request.Input, &input); errorValue != nil {
		refusal := capabilityInvalidInputResponse(request.ToolName, errorValue)
		return pluginRequest{}, &refusal
	}
	source, reference, refusal := service.pluginAddSourceOf(ctx, request.ToolName, input)
	if refusal != nil {
		return pluginRequest{}, refusal
	}
	return pluginRequest{
		source:              source,
		reference:           reference,
		acceptedTools:       input.AcceptedTools,
		forcedApprovalTools: input.ForcedApprovalTools,
	}, nil
}

func (service Service) pluginAddSourceOf(ctx context.Context, toolName string, input pluginAddInput) (externalplugin.Source, string, *capabilities.ToolInvokeResponse) {
	pluginHint, repository, path := strings.TrimSpace(input.PluginHint), strings.TrimSpace(input.Repository), strings.TrimSpace(input.Path)
	if refusal := refusalOfPluginAddTarget(toolName, pluginHint, repository, path); refusal != nil {
		return externalplugin.Source{}, "", refusal
	}
	if pluginHint != "" {
		repository = firstNonEmpty(repository, service.Configuration.WithDefaults().PluginDirectoryRepository)
	}
	commit, reference, refusal := service.commitToInstall(ctx, toolName, repository, strings.TrimSpace(input.Commit), strings.TrimSpace(input.Reference))
	if refusal != nil {
		return externalplugin.Source{}, "", refusal
	}
	source := externalplugin.Source{Repository: repository, Commit: commit, Path: path}
	if pluginHint == "" {
		return source, reference, nil
	}
	entry, refusal := service.directoryPluginNamedBy(ctx, toolName, source, pluginHint)
	if refusal != nil {
		return externalplugin.Source{}, "", refusal
	}
	source.Path = entry.Path
	return source, reference, nil
}

func refusalOfPluginAddTarget(toolName string, pluginHint string, repository string, path string) *capabilities.ToolInvokeResponse {
	var problem error
	switch {
	case pluginHint == "" && repository == "":
		problem = errors.New("name the plugin by pluginHint to install it from the company's directory, or give the repository that holds it")
	case pluginHint != "" && path != "":
		problem = errors.New("pluginHint finds the plugin's path in the directory; give pluginHint or path, not both")
	default:
		return nil
	}
	refusal := capabilityInvalidInputResponse(toolName, problem)
	return &refusal
}

func (service Service) commitToInstall(ctx context.Context, toolName string, repository string, commit string, reference string) (string, string, *capabilities.ToolInvokeResponse) {
	if commit != "" {
		return commit, "", nil
	}
	reference = firstNonEmpty(reference, externalplugin.DefaultBranchReference)
	resolved, errorValue := service.fetcherOfPlugins().ResolveCommit(ctx, repository, reference)
	if errorValue != nil {
		refusal := pluginFailure(toolName, "reference_unresolved", errorValue)
		return "", "", &refusal
	}
	return resolved, reference, nil
}

func (service Service) reviewPlugin(ctx context.Context, request capabilities.ToolInvokeRequest, pluginRequest pluginRequest) capabilities.ToolInvokeResponse {
	installation, refusal := service.preparePluginInstallation(ctx, request, pluginRequest)
	if refusal != nil {
		return *refusal
	}
	facts, _ := json.Marshal(installation.facts())
	return capabilityToolTargetResponse(request.ToolName, capabilities.ApprovalTarget{
		InputField: pluginCommitField,
		ID:         installation.source.Commit,
		Title:      installation.title(),
		Facts:      facts,
		Detail:     installation.review(service.Configuration.CentralPlaneAppURL),
	})
}

func (service Service) installPlugin(ctx context.Context, request capabilities.ToolInvokeRequest, pluginRequest pluginRequest) (capabilities.ToolInvokeResponse, error) {
	installation, refusal := service.preparePluginInstallation(ctx, request, pluginRequest)
	if refusal != nil {
		return *refusal, nil
	}
	if errorValue := service.registerClients(ctx, theCompanysOwn(requesterKeyOf(request.Context)), &installation); errorValue != nil {
		return pluginFailure(request.ToolName, "client_registration_failed", errorValue), nil
	}
	recordInput, errorValue := json.Marshal(installation.recordInput())
	if errorValue != nil {
		return capabilities.ToolInvokeResponse{}, errorValue
	}
	answer, status, errorValue := service.askTheRecord(ctx, pluginSetToolName, "invoke", requestOfTool(request, pluginSetToolName, recordInput))
	if errorValue != nil {
		return capabilities.ToolInvokeResponse{}, errorValue
	}
	if status >= http.StatusBadRequest {
		return recordToolFailure(request.ToolName, status, answer), nil
	}
	installation.recordAdaptations()
	if errorValue := service.refreshPluginCheckouts(ctx); errorValue != nil {
		logPluginEvent("checkout_unplaced", installation.plugin.Name, errorValue.Error())
	}
	return installation.answer(request.ToolName, answer, service.Configuration.CentralPlaneAppURL)
}

func (service Service) preparePluginInstallation(ctx context.Context, request capabilities.ToolInvokeRequest, pluginRequest pluginRequest) (pluginInstallation, *capabilities.ToolInvokeResponse) {
	plugin, errorValue := service.readPluginAt(ctx, pluginRequest.source)
	if errorValue != nil {
		refusal := service.pluginReadFailure(request.ToolName, "plugin_unreadable", errorValue)
		return pluginInstallation{}, &refusal
	}
	if pluginRequest.installed != nil && plugin.Name != pluginRequest.installed.Name {
		refusal := pluginFailure(request.ToolName, "plugin_renamed", fmt.Errorf("the plugin at %s is called %s, not %s; install it with %s instead", pluginRequest.source.Commit, plugin.Name, pluginRequest.installed.Name, pluginAddToolName))
		return pluginInstallation{}, &refusal
	}
	offered, errorValue := externalplugin.Offer(ctx, service.pluginHTTPClient(), plugin.Servers)
	if errorValue != nil {
		refusal := pluginFailure(request.ToolName, "server_unreadable", errorValue)
		return pluginInstallation{}, &refusal
	}
	acceptance, unlisted := pluginRequest.acceptanceOf(plugin, offered)
	accepted, errorValue := externalplugin.Accept(offered, acceptance)
	if errorValue != nil {
		refusal := pluginFailure(request.ToolName, "tool_not_acceptable", errorValue)
		return pluginInstallation{}, &refusal
	}
	clients, errorValue := service.clientsFor(ctx, request, offered)
	if errorValue != nil {
		refusal := pluginFailure(request.ToolName, "client_unreadable", errorValue)
		return pluginInstallation{}, &refusal
	}
	return pluginInstallation{source: pluginRequest.source, reference: pluginRequest.reference, plugin: plugin, offered: offered, accepted: accepted, unlisted: unlisted, clients: clients}, nil
}

func (service Service) readPluginAt(ctx context.Context, source externalplugin.Source) (externalplugin.Plugin, error) {
	checkout, errorValue := service.fetcherOfPlugins().Fetch(ctx, source)
	if errorValue != nil {
		return externalplugin.Plugin{}, errorValue
	}
	defer checkout.Remove()
	return externalplugin.ReadPlugin(checkout.Directory)
}

func (service Service) fetcherOfPlugins() pluginFetcher {
	if service.pluginFetcher != nil {
		return service.pluginFetcher
	}
	return externalplugin.Fetcher{AccountName: service.Configuration.WithDefaults().PluginFetchAccountName}
}

func (service Service) pluginHTTPClient() *http.Client {
	if service.externalHTTPClient != nil {
		return service.externalHTTPClient
	}
	return &http.Client{Timeout: pluginHTTPTimeout}
}

func pluginFailure(toolName string, errorCode string, errorValue error) capabilities.ToolInvokeResponse {
	return capabilitydFailureResponse(toolName, errorCode, "plugin_review", errorValue.Error())
}

func (service Service) pluginReadFailure(toolName string, errorCode string, errorValue error) capabilities.ToolInvokeResponse {
	var missing externalplugin.MissingDirectoryError
	if !errors.As(errorValue, &missing) {
		return pluginFailure(toolName, errorCode, errorValue)
	}
	return capabilitydFailureResponse(toolName, "not_found", "target_resolution", missing.Error()+service.pointerToTheDefaultDirectory(missing.Repository))
}

func (service Service) pointerToTheDefaultDirectory(repository string) string {
	directory := service.Configuration.WithDefaults().PluginDirectoryRepository
	if repository == directory {
		return ""
	}
	return fmt.Sprintf(". The company's plugin directory is %s: %s lists it and %s installs from it by pluginHint when repository is omitted", directory, pluginDirectoryListToolName, pluginAddToolName)
}

func requestOfTool(request capabilities.ToolInvokeRequest, toolName string, input json.RawMessage) capabilities.ToolInvokeRequest {
	carried := request
	carried.ToolName = toolName
	carried.Input = input
	return carried
}

func logPluginEvent(event string, pluginName string, detail string) {
	log.Printf("tool.plugin.%s: plugin=%s %s", event, pluginName, detail)
}
