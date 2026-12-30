package capabilityd

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"net/http"
	"slices"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
	"github.com/yeomyeonggeori/internkim/internal/externalplugin"
)

type listedSecret struct {
	Owner         string `json:"owner"`
	BindingKind   string `json:"bindingKind"`
	BindingTarget string `json:"bindingTarget"`
}

func (service Service) clientsFor(ctx context.Context, request capabilities.ToolInvokeRequest, offered []externalplugin.OfferedServer) (map[string]serverClient, error) {
	clients := map[string]serverClient{}
	var keptBindings map[string]bool
	for _, server := range offered {
		authorization := server.Authorization
		if authorization == nil {
			continue
		}
		bindingTarget, errorValue := externalplugin.ClientBindingTarget(authorization.TokenEndpoint)
		if errorValue != nil {
			return nil, errorValue
		}
		if authorization.IsClientMetadataDocumentSupported {
			clients[server.Server.Name] = serverClient{source: clientSourceMetadataDocument, bindingTarget: bindingTarget}
			continue
		}
		if keptBindings == nil {
			if keptBindings, errorValue = service.companyClientBindings(ctx, request); errorValue != nil {
				return nil, errorValue
			}
		}
		client := keptOrProvisionedClient(*authorization, bindingTarget, keptBindings[bindingTarget])
		if client.mustBeEntered() {
			if client.isShared, errorValue = service.isAClientSharedFor(ctx, authorization.TokenEndpoint); errorValue != nil {
				return nil, errorValue
			}
		}
		clients[server.Server.Name] = client
	}
	return clients, nil
}

func (client serverClient) mustBeEntered() bool {
	return client.source == clientSourceEntered && !client.isKept && !client.isShared
}

func (service Service) isAClientSharedFor(ctx context.Context, tokenEndpoint string) (bool, error) {
	_, errorValue := service.sharedClientIDFor(ctx, tokenEndpoint)
	if errors.Is(errorValue, errClientMissing) {
		return false, nil
	}
	return errorValue == nil, errorValue
}

func keptOrProvisionedClient(authorization externalplugin.Authorization, bindingTarget string, isKept bool) serverClient {
	client := serverClient{source: clientSourceEntered, bindingTarget: bindingTarget, isKept: isKept}
	if authorization.RegistrationEndpoint == "" {
		return client
	}
	client.source = clientSourceRegistered
	client.needsRegistration = !isKept
	client.registration = authorization.RegistrationEndpoint
	return client
}

func (service Service) companyClientBindings(ctx context.Context, request capabilities.ToolInvokeRequest) (map[string]bool, error) {
	answer, status, errorValue := service.askTheRecord(ctx, secretListToolName, "invoke", requestOfTool(request, secretListToolName, json.RawMessage("{}")))
	if errorValue != nil {
		return nil, errorValue
	}
	if status >= http.StatusBadRequest {
		return nil, fmt.Errorf("%s answered %d: %s", secretListToolName, status, answer)
	}
	var listed struct {
		Result struct {
			Secrets []listedSecret `json:"secrets"`
		} `json:"result"`
	}
	if errorValue := json.Unmarshal(answer, &listed); errorValue != nil {
		return nil, errorValue
	}
	bindings := map[string]bool{}
	for _, secret := range listed.Result.Secrets {
		if secret.isACompanyClient() {
			bindings[secret.BindingTarget] = true
		}
	}
	return bindings, nil
}

func (secret listedSecret) isACompanyClient() bool {
	return secret.Owner == externalplugin.ClientSecretOwner && secret.BindingKind == externalplugin.ClientBindingKind
}

func (service Service) registerClients(ctx context.Context, owner secretOwner, installation *pluginInstallation) error {
	for _, serverName := range slices.Sorted(maps.Keys(installation.clients)) {
		client := installation.clients[serverName]
		if !client.needsRegistration {
			continue
		}
		if errorValue := service.registerClient(ctx, owner, client); errorValue != nil {
			return fmt.Errorf("server %s: %w", serverName, errorValue)
		}
		installation.keptClientFor(client.bindingTarget)
		logPluginEvent("client_registered", installation.plugin.Name, "server="+serverName+" host="+client.bindingTarget)
	}
	return nil
}

func (service Service) registerClient(ctx context.Context, owner secretOwner, client serverClient) error {
	if service.secrets == nil {
		return fmt.Errorf("%s registers clients, and this host cannot keep a company secret to hold one", client.registration)
	}
	registered, errorValue := externalplugin.RegisterClient(ctx, service.pluginHTTPClient(), client.registration, service.Configuration.CentralPlaneAppURL)
	if errorValue != nil {
		return errorValue
	}
	return service.secrets.Keep(ctx,
		owner,
		client.bindingTarget+" oauth client",
		secretBinding{Kind: externalplugin.ClientBindingKind, Target: client.bindingTarget},
		map[string]string{externalplugin.ClientIDFieldLabel: registered.ID},
		map[string]string{externalplugin.ClientSecretFieldLabel: registered.Secret},
	)
}

func (installation *pluginInstallation) keptClientFor(bindingTarget string) {
	for serverName, client := range installation.clients {
		if client.bindingTarget == bindingTarget {
			client.isKept = true
			client.needsRegistration = false
			installation.clients[serverName] = client
		}
	}
}
