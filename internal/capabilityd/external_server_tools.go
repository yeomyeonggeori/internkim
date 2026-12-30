package capabilityd

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"strings"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
	"github.com/yeomyeonggeori/internkim/internal/externalplugin"
	"github.com/yeomyeonggeori/internkim/pkg/capabilityprotocol"
)

const (
	pluginServerGetToolName   = "plugin_server_get"
	connectionRequestToolName = "connection_request"
	descriptorMetaKey         = "kim.intern/descriptor"
)

var errServerNotInstalled = errors.New("no installed plugin has this server")

type installedServer struct {
	Name                    string                        `json:"name"`
	URL                     string                        `json:"url"`
	Scopes                  []string                      `json:"scopes"`
	AuthorizationParameters []authorizationParameter      `json:"authorizationParameters"`
	Authorization           *installedServerAuthorization `json:"authorization"`
}

type installedServerAuthorization struct {
	AuthorizationEndpoint string `json:"authorizationEndpoint"`
	TokenEndpoint         string `json:"tokenEndpoint"`
	RevocationEndpoint    string `json:"revocationEndpoint"`
	ClientSource          string `json:"clientSource"`
}

type acceptedExternalTool struct {
	Tool           string `json:"tool"`
	DescriptorJSON string `json:"descriptorJSON"`
}

type installedExternalServer struct {
	Plugin        string                 `json:"plugin"`
	Server        installedServer        `json:"server"`
	AcceptedTools []acceptedExternalTool `json:"acceptedTools"`
}

type listedExternalTool struct {
	Name        string                     `json:"name"`
	Description string                     `json:"description,omitempty"`
	InputSchema json.RawMessage            `json:"inputSchema"`
	Meta        map[string]json.RawMessage `json:"_meta"`
}

type externalRefusal struct {
	Content           []map[string]string    `json:"content"`
	StructuredContent externalRefusalContent `json:"structuredContent"`
	IsError           bool                   `json:"isError"`
}

type externalRefusalContent struct {
	Code     string `json:"code"`
	Server   string `json:"server"`
	Recovery string `json:"recovery,omitempty"`
}

func (service Service) installedExternalServer(ctx context.Context, caller externalServerCaller) (installedExternalServer, error) {
	input, errorValue := json.Marshal(map[string]string{"server": caller.server})
	if errorValue != nil {
		return installedExternalServer{}, errorValue
	}
	request := capabilities.ToolInvokeRequest{
		ToolName: pluginServerGetToolName,
		Input:    input,
		Context:  capabilities.ToolInvokeContext{RequesterEmail: caller.requesterEmail},
	}
	answer, status, errorValue := service.askTheRecord(ctx, pluginServerGetToolName, "invoke", request)
	if errorValue != nil {
		return installedExternalServer{}, errorValue
	}
	if status == http.StatusNotFound {
		return installedExternalServer{}, errServerNotInstalled
	}
	if status >= http.StatusBadRequest {
		return installedExternalServer{}, fmt.Errorf("%s answered %d: %s", pluginServerGetToolName, status, answer)
	}
	var answered struct {
		Result installedExternalServer `json:"result"`
	}
	if errorValue := json.Unmarshal(answer, &answered); errorValue != nil {
		return installedExternalServer{}, fmt.Errorf("%s: %w", pluginServerGetToolName, errorValue)
	}
	return answered.Result, nil
}

func (service Service) listExternalTools(ctx context.Context, caller externalServerCaller) (any, *jsonRPCError) {
	installed, errorValue := service.installedExternalServer(ctx, caller)
	if errors.Is(errorValue, errServerNotInstalled) {
		return map[string][]listedExternalTool{"tools": {}}, nil
	}
	if errorValue != nil {
		return nil, &jsonRPCError{Code: jsonRPCInternalError, Message: errorValue.Error()}
	}
	tools := make([]listedExternalTool, 0, len(installed.AcceptedTools))
	for _, accepted := range installed.AcceptedTools {
		listed, errorValue := listedExternalToolOf(accepted)
		if errorValue != nil {
			return nil, &jsonRPCError{Code: jsonRPCInternalError, Message: fmt.Sprintf("the descriptor kept for %s: %v", accepted.Tool, errorValue)}
		}
		tools = append(tools, listed)
	}
	return map[string][]listedExternalTool{"tools": tools}, nil
}

func listedExternalToolOf(accepted acceptedExternalTool) (listedExternalTool, error) {
	var descriptor capabilityprotocol.Descriptor
	if errorValue := json.Unmarshal([]byte(accepted.DescriptorJSON), &descriptor); errorValue != nil {
		return listedExternalTool{}, errorValue
	}
	return listedExternalTool{
		Name:        descriptor.Name,
		Description: descriptor.Description,
		InputSchema: descriptor.InputSchema,
		Meta:        map[string]json.RawMessage{descriptorMetaKey: json.RawMessage(accepted.DescriptorJSON)},
	}, nil
}

func (service Service) callExternalTool(ctx context.Context, caller externalServerCaller, parameters json.RawMessage) (any, *jsonRPCError) {
	var call externalplugin.ToolCall
	if errorValue := json.Unmarshal(parameters, &call); errorValue != nil {
		return nil, &jsonRPCError{Code: jsonRPCInvalidRequest, Message: errorValue.Error()}
	}
	answer, outcome := service.answerExternalTool(ctx, caller, call)
	log.Printf("capability.external_call: server=%s tool=%s requester=%s outcome=%s", caller.server, call.Name, caller.requesterEmail, outcome)
	return answer, nil
}

func (service Service) answerExternalTool(ctx context.Context, caller externalServerCaller, call externalplugin.ToolCall) (any, string) {
	installed, errorValue := service.installedExternalServer(ctx, caller)
	if errors.Is(errorValue, errServerNotInstalled) {
		return refusedExternalCall(caller.server, "server_not_installed", "no plugin the company installed has a server called "+caller.server)
	}
	if errorValue != nil {
		return refusedExternalCall(caller.server, "record_unreachable", errorValue.Error())
	}
	toolName, isAccepted := installed.acceptedToolNamed(call.Name)
	if !isAccepted {
		return refusedExternalCall(caller.server, "tool_not_accepted", fmt.Sprintf("%s is not a tool an administrator accepted from %s", call.Name, caller.server))
	}
	accessToken, errorValue := service.accessTokenFor(ctx, caller.requesterEmail, installed.Server)
	if errorValue != nil {
		return refusedAccess(caller, errorValue)
	}
	call.Name = toolName
	access := externalplugin.ServerAccess{URL: installed.Server.URL, AccessToken: accessToken, Language: caller.language}
	result, errorValue := externalplugin.CallTool(ctx, service.pluginHTTPClient(), access, call)
	if errors.Is(errorValue, externalplugin.ErrUnauthorized) {
		service.externalTokens.forget(externalGrantKey{requesterEmail: caller.requesterEmail, server: installed.Server.Name})
		return refusedExternalCall(caller.server, "access_refused", errorValue.Error())
	}
	if errorValue != nil {
		return refusedExternalCall(caller.server, "external_server_failed", errorValue.Error())
	}
	if result.NeedsInput() {
		return result, "asked_the_requester"
	}
	return result, "answered"
}

func (installed installedExternalServer) acceptedToolNamed(name string) (string, bool) {
	toolName, hasPrefix := strings.CutPrefix(name, installed.Server.Name+externalplugin.ToolNameSeparator)
	if !hasPrefix {
		return "", false
	}
	for _, accepted := range installed.AcceptedTools {
		if accepted.Tool == toolName {
			return toolName, true
		}
	}
	return "", false
}

func refusedAccess(caller externalServerCaller, errorValue error) (any, string) {
	switch {
	case errors.Is(errorValue, errClientReplaced):
		return refusedUntilConnected(caller, fmt.Sprintf("%s connected %s through an OAuth client the company has since replaced, so that connection no longer works; %s connects them again", caller.requesterEmail, caller.server, connectionRequestToolName))
	case errors.Is(errorValue, errNotConnected):
		return refusedUntilConnected(caller, fmt.Sprintf("%s has not connected %s; %s connects them", caller.requesterEmail, caller.server, connectionRequestToolName))
	case errors.Is(errorValue, errSecretsUnavailable):
		return refusedExternalCall(caller.server, "secrets_unavailable", errorValue.Error())
	case errors.Is(errorValue, errClientMissing):
		return refusedExternalCall(caller.server, "client_missing", errorValue.Error())
	default:
		return refusedExternalCall(caller.server, "token_refresh_failed", errorValue.Error())
	}
}

func refusedUntilConnected(caller externalServerCaller, message string) (externalRefusal, string) {
	refusal, code := refusedExternalCall(caller.server, "not_connected", message)
	refusal.StructuredContent.Recovery = connectionRequestToolName
	return refusal, code
}

func refusedExternalCall(server string, code string, message string) (externalRefusal, string) {
	return externalRefusal{
		Content:           []map[string]string{{"type": "text", "text": message}},
		StructuredContent: externalRefusalContent{Code: code, Server: server},
		IsError:           true,
	}, code
}
