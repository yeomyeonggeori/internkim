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
	Server            string `json:"server"`
	Revocation        string `json:"revocation"`
	RevocationRefusal string `json:"revocationRefusal,omitempty"`
}

type pendingConnection struct {
	server      connectableServer
	client      externalplugin.OAuthClient
	verifier    string
	redirectURI string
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
	if open, isOpen := service.connectionHandoffs.openFor(requester); isOpen {
		return connectionPageWaitingResponse(request.ToolName, open)
	}
	server, refusal := service.connectableServerNamedBy(ctx, request, serverHint)
	if refusal != nil {
		return *refusal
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
	client, refusal := service.clientOf(ctx, request, server)
	if refusal != nil {
		return openHandoff{}, refusal
	}
	proofKey, errorValue := externalplugin.NewProofKey()
	if errorValue != nil {
		return openHandoff{}, connectionRefusal(request.ToolName, "consent_unprepared", errorValue)
	}
	connection := pendingConnection{server: server, client: client, verifier: proofKey.Verifier, redirectURI: externalplugin.RedirectAddress(service.Configuration.CentralPlaneAppURL)}
	handoffID := newWorkID()
	redirect, errorValue := connection.redirectRequirement(handoffID, proofKey.Challenge)
	if errorValue != nil {
		return openHandoff{}, connectionRefusal(request.ToolName, "consent_unprepared", errorValue)
	}
	return openHandoff{
		handoffID:  handoffID,
		requester:  requesterKeyOf(request.Context),
		place:      theConnectionPage,
		step:       "connect " + server.Name,
		redirect:   &redirect,
		connection: &connection,
		expiresAt:  time.Now().Add(browserHandoffLifetime),
	}, nil
}

func (connection pendingConnection) redirectRequirement(state string, challenge string) (redirectRequirement, error) {
	authorization := connection.server.Authorization
	authorizationURL, errorValue := externalplugin.AuthorizationAddress(externalplugin.ConsentRequest{
		AuthorizationEndpoint: authorization.AuthorizationEndpoint,
		ClientID:              connection.client.ID,
		RedirectURI:           connection.redirectURI,
		Scopes:                connection.server.Scopes,
		Parameters:            connection.server.authorizationParameters(),
		State:                 state,
		Challenge:             challenge,
	})
	if errorValue != nil {
		return redirectRequirement{}, errorValue
	}
	endpoint, errorValue := url.Parse(authorization.AuthorizationEndpoint)
	if errorValue != nil {
		return redirectRequirement{}, errorValue
	}
	return redirectRequirement{Plugin: connection.server.Plugin, Server: connection.server.Name, Host: endpoint.Hostname(), Scopes: connection.server.Scopes, AuthorizationURL: authorizationURL}, nil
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
	requester := requesterKeyOf(request.Context)
	service.letGoOfTheConnectionPage(openHandoff{requester: requester, handoffID: handoffID})
	handoff, isKept := service.connectionHandoffs.takeEnded(requester, handoffID)
	if status.Status != relayHandoffDone {
		return connectionEndedResponse(request.ToolName, status.endedAs(), connectedServerName(handoff, serverHint))
	}
	if !isKept || handoff.connection == nil {
		return connectionFailure(request.ToolName, "consent_lost", "the requester consented, but the proof key the consent was asked with is not held here: it was asked on another box, or before this one restarted. Call "+connectionRequestToolName+" again"), nil
	}
	if errorValue := service.keepTheGrant(ctx, request, *handoff.connection, status.Code); errorValue != nil {
		return connectionFailure(request.ToolName, "connection_not_kept", errorValue.Error()), nil
	}
	log.Printf("tool.connection.kept: handoff=%s server=%s", handoffID, handoff.connection.server.Name)
	return connectionEndedResponse(request.ToolName, relayHandoffDone, handoff.connection.server.Name)
}

func (service Service) keepTheGrant(ctx context.Context, request capabilities.ToolInvokeRequest, connection pendingConnection, code string) error {
	if code == "" {
		return errors.New("the page ended done without the code the authorization server sent back, so nothing was kept")
	}
	binding, errorValue := grantBindingOf(connection.server)
	if errorValue != nil {
		return errorValue
	}
	refreshToken, errorValue := externalplugin.ExchangeCode(ctx, service.pluginHTTPClient(), connection.server.Authorization.TokenEndpoint, connection.client, code, connection.verifier, connection.redirectURI)
	if errorValue != nil {
		return errorValue
	}
	return service.secrets.Keep(ctx, theRequestersOwn(requesterKeyOf(request.Context)), connection.server.Name, binding, map[string]string{}, map[string]string{externalplugin.RefreshTokenFieldLabel: refreshToken})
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
	fields, errorValue := service.secrets.Open(ctx, theRequestersOwn(requesterKeyOf(request.Context)), server.Name, binding)
	if errors.Is(errorValue, errSecretNotKept) {
		return "", connectionRefusal(request.ToolName, "not_connected", fmt.Errorf("the requester has not connected %s, so there is nothing to disconnect", server.Name))
	}
	if errorValue != nil {
		return "", connectionRefusal(request.ToolName, "grant_unreadable", errorValue)
	}
	return fields[externalplugin.RefreshTokenFieldLabel], nil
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
	log.Printf("tool.connection.deleted: server=%s revocation=%s", result.Server, result.Revocation)
	document, errorValue := json.Marshal(result)
	if errorValue != nil {
		return capabilities.ToolInvokeResponse{}, errorValue
	}
	return capabilitySuccessResponseFrom(request.ToolName, "ok", document, capabilityResponseOrigin{Provider: connectionProvider, SelectedBackend: capabilities.LLMBackendDevice})
}

func grantBindingOf(server connectableServer) (secretBinding, error) {
	host, errorValue := externalplugin.GrantBindingTarget(server.URL)
	if errorValue != nil {
		return secretBinding{}, errorValue
	}
	return secretBinding{Kind: externalplugin.GrantBindingKind, Target: host}, nil
}

func connectedServerName(handoff openHandoff, serverHint string) string {
	if handoff.connection != nil {
		return handoff.connection.server.Name
	}
	return strings.TrimSpace(serverHint)
}

func connectionEndedResponse(toolName string, ended string, server string) (capabilities.ToolInvokeResponse, error) {
	document, errorValue := json.Marshal(connectionRequestResult{Ended: ended, Server: server})
	if errorValue != nil {
		return capabilities.ToolInvokeResponse{}, errorValue
	}
	return capabilitySuccessResponseFrom(toolName, "ok", document, capabilityResponseOrigin{Provider: connectionProvider, SelectedBackend: capabilities.LLMBackendDevice})
}

func connectionPageWaitingResponse(toolName string, handoff openHandoff) capabilities.ToolInvokeResponse {
	return commandFailedResponse(toolName, connectionProvider, fmt.Sprintf(
		"the requester already has a page open to connect %s until they finish it, close it or it ends at %s, so nothing more was asked; wait for it to end",
		handoff.redirect.Server, handoff.expiresAt.UTC().Format(time.RFC3339)))
}

func connectionFailure(toolName string, errorCode string, message string) capabilities.ToolInvokeResponse {
	return capabilitydFailureResponse(toolName, errorCode, "connection", message)
}

func connectionRefusal(toolName string, errorCode string, errorValue error) *capabilities.ToolInvokeResponse {
	refusal := connectionFailure(toolName, errorCode, errorValue.Error())
	return &refusal
}
