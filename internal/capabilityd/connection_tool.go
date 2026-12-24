package capabilityd

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/url"
	"strings"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
	"github.com/yeomyeonggeori/internkim/internal/externalplugin"
)

const (
	connectionDeleteToolName = "connection_delete"
	secretDeleteToolName     = "secret_delete"
	connectionProvider       = "connection"
)

const (
	revocationRevoked     = "revoked"
	revocationUnavailable = "unavailable"
	revocationRefused     = "refused"
)

const secretsUnavailableMessage = "this host cannot open or keep a secret yet, so no account can be connected or disconnected on it; nothing was asked of the requester"

type connectionRequestInput struct {
	ServerHint string `json:"serverHint"`
	Handoff    string `json:"handoff"`
}

type connectionRequestResult struct {
	Ended  string `json:"ended"`
	Server string `json:"server"`
}

type connectionDeleteInput struct {
	ServerHint string `json:"serverHint"`
}

type connectionDeleteResult struct {
	Server            string               `json:"server"`
	Revocation        string               `json:"revocation"`
	RevocationRefusal string               `json:"revocationRefusal,omitempty"`
	Forgotten         forgottenToolResults `json:"forgotten"`
	ForgettingRefusal string               `json:"forgettingRefusal,omitempty"`
}

type connectionConsent struct {
	handoffID   string
	server      connectableServer
	client      externalplugin.OAuthClient
	redirectURI string
	proofKey    externalplugin.ProofKey
}

func (service Service) invokeConnectionRequestTool(ctx context.Context, request capabilities.ToolInvokeRequest) (capabilities.ToolInvokeResponse, error) {
	var input connectionRequestInput
	if errorValue := decodeBrowserToolInput(request.Input, &input); errorValue != nil {
		return capabilityInvalidInputResponse(request.ToolName, errorValue), nil
	}
	if handoffID := strings.TrimSpace(input.Handoff); handoffID != "" {
		return service.reportTheConnection(ctx, request, handoffID, input.ServerHint)
	}
	return service.handTheConnectionPageOver(ctx, request, input.ServerHint), nil
}

func (service Service) handTheConnectionPageOver(ctx context.Context, request capabilities.ToolInvokeRequest, serverHint string) capabilities.ToolInvokeResponse {
	requester := requesterKeyOf(request.Context)
	if requester == "" || strings.TrimSpace(request.Context.ConversationID) == "" {
		return commandFailedResponse(request.ToolName, connectionProvider, nobodyToHandOverToMessage)
	}
	if service.secrets == nil {
		return connectionFailure(request.ToolName, "secrets_unavailable", secretsUnavailableMessage)
	}
	server, refusal := service.connectableServerNamedBy(ctx, request, serverHint)
	if refusal != nil {
		return *refusal
	}
	if open, isOpen := service.pageStillOpenFor(service.connectionHandoffs, requester, service.letGoOfTheConnectionPage); isOpen {
		return connectionPageStillOpenResponse(request, open, server)
	}
	handoff, refusal := service.consentHandoffFor(ctx, request, server)
	if refusal != nil {
		return *refusal
	}
	if errorValue := service.registerHandoffWithTheRelay(ctx, handoff); errorValue != nil {
		return commandFailedResponse(request.ToolName, connectionProvider, errorValue.Error()+"; nothing was asked of the requester")
	}
	service.connectionHandoffs.open(handoff)
	log.Printf("tool.connection.page_handed_over: handoff=%s server=%s expiresAt=%s", handoff.handoffID, server.Name, handoff.expiresAt.UTC().Format(time.RFC3339))
	go service.watchUntilItEnds(service.connectionHandoffs, handoff, service.letGoOfTheConnectionPage)
	return handoffRequiredResponse(request.ToolName, handoff)
}

func (service Service) consentHandoffFor(ctx context.Context, request capabilities.ToolInvokeRequest, server connectableServer) (openHandoff, *capabilities.ToolInvokeResponse) {
	consent, refusal := service.consentOf(ctx, request, server, newWorkID())
	if refusal != nil {
		return openHandoff{}, refusal
	}
	redirect, errorValue := consent.redirectRequirement()
	if errorValue != nil {
		return openHandoff{}, connectionRefusal(request.ToolName, "consent_unprepared", errorValue)
	}
	return openHandoff{
		handoffID: consent.handoffID,
		requester: requesterKeyOf(request.Context),
		place:     theConnectionPage,
		step:      "connect " + server.Name,
		redirect:  &redirect,
		askedIn:   askingPlaceOf(request.Context),
		expiresAt: time.Now().Add(browserHandoffLifetime),
	}, nil
}

func (service Service) consentOf(ctx context.Context, request capabilities.ToolInvokeRequest, server connectableServer, handoffID string) (connectionConsent, *capabilities.ToolInvokeResponse) {
	client, refusal := service.clientOf(ctx, request, server)
	if refusal != nil {
		return connectionConsent{}, refusal
	}
	proofKey, errorValue := service.consentProofKeyFor(handoffID)
	if errorValue != nil {
		return connectionConsent{}, connectionRefusal(request.ToolName, "proof_key_unavailable", errorValue)
	}
	return connectionConsent{
		handoffID:   handoffID,
		server:      server,
		client:      client,
		redirectURI: externalplugin.RedirectAddress(service.Configuration.CentralPlaneAppURL),
		proofKey:    proofKey,
	}, nil
}

func (service Service) consentProofKeyFor(handoffID string) (externalplugin.ProofKey, error) {
	keyring, errorValue := service.companyKeyring()
	if errorValue != nil {
		return externalplugin.ProofKey{}, fmt.Errorf("a consent's proof key is derived from the company key, which this box could not load: %w", errorValue)
	}
	seed, errorValue := keyring.ConsentProofSeed(handoffID)
	if errorValue != nil {
		return externalplugin.ProofKey{}, fmt.Errorf("a consent's proof key is derived from the company key: %w", errorValue)
	}
	return externalplugin.ProofKeyFrom(seed), nil
}

func (consent connectionConsent) redirectRequirement() (redirectRequirement, error) {
	authorization := consent.server.Authorization
	authorizationURL, errorValue := externalplugin.AuthorizationAddress(externalplugin.ConsentRequest{
		AuthorizationEndpoint: authorization.AuthorizationEndpoint,
		ClientID:              consent.client.ID,
		RedirectURI:           consent.redirectURI,
		Scopes:                consent.server.Scopes,
		Parameters:            consent.server.authorizationParameters(),
		State:                 consent.handoffID,
		Challenge:             consent.proofKey.Challenge,
	})
	if errorValue != nil {
		return redirectRequirement{}, errorValue
	}
	endpoint, errorValue := url.Parse(authorization.AuthorizationEndpoint)
	if errorValue != nil {
		return redirectRequirement{}, errorValue
	}
	return redirectRequirement{Plugin: consent.server.Plugin, Server: consent.server.Name, Host: endpoint.Hostname(), Scopes: consent.server.Scopes, AuthorizationURL: authorizationURL}, nil
}

func (service Service) clientOf(ctx context.Context, request capabilities.ToolInvokeRequest, server connectableServer) (externalplugin.OAuthClient, *capabilities.ToolInvokeResponse) {
	client, errorValue := service.oauthClientOf(ctx, requesterKeyOf(request.Context), *server.Authorization)
	if errors.Is(errorValue, errClientMissing) {
		return externalplugin.OAuthClient{}, connectionRefusal(request.ToolName, "client_missing", fmt.Errorf(
			"%w, so %s cannot be connected yet: an administrator enters one as the plugin's setup skill says, as a company secret bound to that host", errorValue, server.Name))
	}
	if errorValue != nil {
		return externalplugin.OAuthClient{}, connectionRefusal(request.ToolName, "client_unreadable", errorValue)
	}
	return client, nil
}

func (service Service) letGoOfTheConnectionPage(handoff openHandoff) {
	if _, isEnded := service.connectionHandoffs.end(handoff.requester, handoff.handoffID); isEnded {
		log.Printf("tool.connection.page_ended: handoff=%s", handoff.handoffID)
	}
}

func (service Service) reportTheConnection(ctx context.Context, request capabilities.ToolInvokeRequest, handoffID string, serverHint string) (capabilities.ToolInvokeResponse, error) {
	if !isCarriedOutOnAHold(request) {
		return commandFailedResponse(request.ToolName, connectionProvider, handoffInputField+" is set only by the runtime once the requester has had the page; call "+connectionRequestToolName+" without it"), nil
	}
	if refusal, isRefused := service.refusalUnlessTheLedgerRedeems(ctx, request); isRefused {
		return refusal, nil
	}
	status, errorValue := service.handoffStatusAtTheRelay(ctx, handoffID)
	if errorValue != nil {
		return commandFailedResponse(request.ToolName, connectionProvider, errorValue.Error()), nil
	}
	if !status.hasEnded() {
		return pageUnfinishedResponse(request.ToolName, connectionProvider), nil
	}
	service.letGoOfTheConnectionPage(openHandoff{requester: requesterKeyOf(request.Context), handoffID: handoffID})
	if status.Status != relayHandoffDone {
		return connectionEndedResponse(request.ToolName, status.endedAs(), strings.TrimSpace(serverHint))
	}
	if service.secrets == nil {
		return connectionFailure(request.ToolName, "secrets_unavailable", secretsUnavailableMessage), nil
	}
	server, refusal := service.connectableServerNamedBy(ctx, request, serverHint)
	if refusal != nil {
		return *refusal, nil
	}
	consent, refusal := service.consentOf(ctx, request, server, handoffID)
	if refusal != nil {
		return *refusal, nil
	}
	if errorValue := service.keepTheGrant(ctx, request, consent, status.Code); errorValue != nil {
		return connectionFailure(request.ToolName, "connection_not_kept", errorValue.Error()), nil
	}
	log.Printf("tool.connection.kept: handoff=%s server=%s", handoffID, server.Name)
	return connectionEndedResponse(request.ToolName, relayHandoffDone, server.Name)
}

func (service Service) keepTheGrant(ctx context.Context, request capabilities.ToolInvokeRequest, consent connectionConsent, code string) error {
	if code == "" {
		return errors.New("the page ended done without the code the authorization server sent back, so nothing was kept")
	}
	binding, errorValue := grantBindingOf(consent.server)
	if errorValue != nil {
		return errorValue
	}
	refreshToken, errorValue := externalplugin.ExchangeCode(ctx, service.pluginHTTPClient(), consent.server.Authorization.TokenEndpoint, consent.client, code, consent.proofKey.Verifier, consent.redirectURI)
	if errorValue != nil {
		return errorValue
	}
	return service.secrets.Keep(ctx, theRequestersOwn(requesterKeyOf(request.Context)), consent.server.Name, binding, map[string]string{}, map[string]string{externalplugin.RefreshTokenFieldLabel: refreshToken})
}

func (service Service) invokeConnectionDeleteTool(ctx context.Context, request capabilities.ToolInvokeRequest) (capabilities.ToolInvokeResponse, error) {
	var input connectionDeleteInput
	if errorValue := json.Unmarshal(request.Input, &input); errorValue != nil {
		return capabilityInvalidInputResponse(request.ToolName, errorValue), nil
	}
	if service.secrets == nil {
		return connectionFailure(request.ToolName, "secrets_unavailable", secretsUnavailableMessage), nil
	}
	server, refusal := service.connectableServerNamedBy(ctx, request, input.ServerHint)
	if refusal != nil {
		return *refusal, nil
	}
	refreshToken, refusal := service.grantOf(ctx, request, server)
	if refusal != nil {
		return *refusal, nil
	}
	result := service.revokeTheGrant(ctx, request, server, refreshToken)
	return service.deleteTheGrant(ctx, request, result)
}

func (service Service) grantOf(ctx context.Context, request capabilities.ToolInvokeRequest, server connectableServer) (string, *capabilities.ToolInvokeResponse) {
	binding, errorValue := grantBindingOf(server)
	if errorValue != nil {
		return "", connectionRefusal(request.ToolName, "server_unreadable", errorValue)
	}
	grant, errorValue := service.secrets.Open(ctx, theRequestersOwn(requesterKeyOf(request.Context)), server.Name, binding)
	if errors.Is(errorValue, errSecretNotKept) {
		return "", connectionRefusal(request.ToolName, "not_connected", fmt.Errorf("the requester has not connected %s, so there is nothing to disconnect", server.Name))
	}
	if errorValue != nil {
		return "", connectionRefusal(request.ToolName, "grant_unreadable", errorValue)
	}
	return grant.withheldFields[externalplugin.RefreshTokenFieldLabel], nil
}

func (service Service) revokeTheGrant(ctx context.Context, request capabilities.ToolInvokeRequest, server connectableServer, refreshToken string) connectionDeleteResult {
	result := connectionDeleteResult{Server: server.Name, Revocation: revocationUnavailable}
	if server.Authorization.RevocationEndpoint == "" {
		return result
	}
	client, refusal := service.clientOf(ctx, request, server)
	if refusal != nil {
		result.Revocation, result.RevocationRefusal = revocationRefused, refusal.Message
		return result
	}
	if errorValue := externalplugin.RevokeToken(ctx, service.pluginHTTPClient(), server.Authorization.RevocationEndpoint, client, refreshToken); errorValue != nil {
		result.Revocation, result.RevocationRefusal = revocationRefused, errorValue.Error()
		return result
	}
	result.Revocation = revocationRevoked
	return result
}

func (service Service) deleteTheGrant(ctx context.Context, request capabilities.ToolInvokeRequest, result connectionDeleteResult) (capabilities.ToolInvokeResponse, error) {
	input, errorValue := json.Marshal(map[string]string{"secretHint": result.Server, "owner": "requester"})
	if errorValue != nil {
		return capabilities.ToolInvokeResponse{}, errorValue
	}
	answer, status, errorValue := service.askTheRecord(ctx, secretDeleteToolName, "invoke", requestOfTool(request, secretDeleteToolName, input))
	if errorValue != nil {
		return capabilities.ToolInvokeResponse{}, errorValue
	}
	if status >= 400 {
		return recordToolFailure(request.ToolName, status, answer), nil
	}
	result = service.forgetWhatTheServerAnswered(ctx, request, result)
	log.Printf("tool.connection.deleted: server=%s revocation=%s forgottenToolCalls=%d forgettingRefused=%t", result.Server, result.Revocation, result.Forgotten.ToolCalls, result.ForgettingRefusal != "")
	document, errorValue := json.Marshal(result)
	if errorValue != nil {
		return capabilities.ToolInvokeResponse{}, errorValue
	}
	return capabilitySuccessResponseFrom(request.ToolName, "ok", document, capabilityResponseOrigin{Provider: connectionProvider, SelectedBackend: capabilities.LLMBackendDevice})
}

func (service Service) forgetWhatTheServerAnswered(ctx context.Context, request capabilities.ToolInvokeRequest, result connectionDeleteResult) connectionDeleteResult {
	forgotten, errorValue := service.forgetToolResults(ctx, toolResultForgetting{
		RequesterPersonID: request.Context.RequesterPersonID,
		ToolNamePrefix:    externalplugin.ToolName(result.Server, ""),
	})
	if errorValue != nil {
		result.ForgettingRefusal = errorValue.Error()
		return result
	}
	result.Forgotten = forgotten
	return result
}

func grantBindingOf(server connectableServer) (secretBinding, error) {
	host, errorValue := externalplugin.GrantBindingTarget(server.URL)
	if errorValue != nil {
		return secretBinding{}, errorValue
	}
	return secretBinding{Kind: externalplugin.GrantBindingKind, Target: host}, nil
}

func connectionEndedResponse(toolName string, ended string, server string) (capabilities.ToolInvokeResponse, error) {
	document, errorValue := json.Marshal(connectionRequestResult{Ended: ended, Server: server})
	if errorValue != nil {
		return capabilities.ToolInvokeResponse{}, errorValue
	}
	return capabilitySuccessResponseFrom(toolName, "ok", document, capabilityResponseOrigin{Provider: connectionProvider, SelectedBackend: capabilities.LLMBackendDevice})
}

func connectionPageStillOpenResponse(request capabilities.ToolInvokeRequest, open openHandoff, server connectableServer) capabilities.ToolInvokeResponse {
	if open.askedIn == askingPlaceOf(request.Context) && open.redirect.connects(server) {
		return handoffRequiredResponse(request.ToolName, open)
	}
	return commandFailedResponse(request.ToolName, connectionProvider, fmt.Sprintf(
		"the requester already has a page open to connect %s until they finish it, close it or it ends at %s, so nothing more was asked; wait for it to end",
		open.redirect.Server, open.expiresAt.UTC().Format(time.RFC3339)))
}

func connectionFailure(toolName string, errorCode string, message string) capabilities.ToolInvokeResponse {
	return capabilitydFailureResponse(toolName, errorCode, "connection", message)
}

func connectionRefusal(toolName string, errorCode string, errorValue error) *capabilities.ToolInvokeResponse {
	refusal := connectionFailure(toolName, errorCode, errorValue.Error())
	return &refusal
}
