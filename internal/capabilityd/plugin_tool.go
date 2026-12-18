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
	Open(ctx context.Context, owner secretOwner, name string, binding secretBinding) (map[string]string, error)
	OpenBoundTo(ctx context.Context, owner secretOwner, binding secretBinding) (map[string]string, error)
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
	repository := strings.TrimSpace(input.Repository)
	commit, reference, refusal := service.commitToInstall(ctx, request.ToolName, repository, strings.TrimSpace(input.Commit), strings.TrimSpace(input.Reference))
	if refusal != nil {
		return pluginRequest{}, refusal
	}
	return pluginRequest{
		source:              externalplugin.Source{Repository: repository, Commit: commit, Path: strings.TrimSpace(input.Path)},
		reference:           reference,
		acceptedTools:       input.AcceptedTools,
		forcedApprovalTools: input.ForcedApprovalTools,
	}, nil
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
	return capabilityToolTargetResponse(request.ToolName, capabilities.ApprovalTarget{
		InputField: pluginCommitField,
		ID:         installation.source.Commit,
		Title:      installation.title(),
		Preview:    installation.review(service.Configuration.CentralPlaneAppURL),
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
		refusal := pluginFailure(request.ToolName, "plugin_unreadable", errorValue)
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

func requestOfTool(request capabilities.ToolInvokeRequest, toolName string, input json.RawMessage) capabilities.ToolInvokeRequest {
	carried := request
	carried.ToolName = toolName
	carried.Input = input
	return carried
}

func logPluginEvent(event string, pluginName string, detail string) {
	log.Printf("tool.plugin.%s: plugin=%s %s", event, pluginName, detail)
}
