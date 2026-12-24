package capabilityd

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"strings"

	"github.com/yeomyeonggeori/internkim/internal/modelladder"
	"github.com/yeomyeonggeori/internkim/internal/runtime/blueclaw"
	"github.com/yeomyeonggeori/internkim/internal/servicetoken"
)

const (
	externalServerCallLimit        = 8 << 20
	externalServerProtocolVersion  = "2026-07-28"
	externalServerHandshakeVersion = "2025-06-18"
	acceptLanguageHeader           = "Accept-Language"
)

// JSON-RPC 2.0 section 5.1 error codes.
const (
	jsonRPCParseError     = -32700
	jsonRPCInvalidRequest = -32600
	jsonRPCMethodNotFound = -32601
	jsonRPCInternalError  = -32603
)

type externalServerCall struct {
	ID     json.RawMessage `json:"id"`
	Method string          `json:"method"`
	Params json.RawMessage `json:"params"`
}

type externalServerReply struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id"`
	Result  any             `json:"result,omitempty"`
	Error   *jsonRPCError   `json:"error,omitempty"`
}

type jsonRPCError struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
}

type externalServerCaller struct {
	requesterEmail string
	server         string
	language       string
}

func startExternalServerProxy(ctx context.Context, service Service) error {
	address := strings.TrimSpace(service.Configuration.ExternalServerListenAddress)
	if address == "" {
		return nil
	}
	if strings.TrimSpace(service.Configuration.ServiceTokenPath) == "" {
		return errors.New("the external server proxy answers only callers carrying the service token, and --service-token names none")
	}
	listener, errorValue := net.Listen("tcp", address)
	if errorValue != nil {
		return fmt.Errorf("listening for external server calls on %s: %w", address, errorValue)
	}
	if service.secrets == nil {
		log.Printf("capability.external_server_proxy_without_secrets: address=%s every call to a server that needs a sign-in is refused until this host opens secrets", address)
	}
	go serveOnLoopback(ctx, "external_server_proxy", listener, service.externalServerHandler())
	return nil
}

func (service Service) externalServerHandler() http.Handler {
	multiplexer := http.NewServeMux()
	multiplexer.HandleFunc("POST "+blueclaw.CompanyHostExternalServerPath+"{server}", service.answerExternalServerCall)
	return servicetoken.Require(service.Configuration.ServiceTokenPath, multiplexer)
}

func (service Service) answerExternalServerCall(response http.ResponseWriter, request *http.Request) {
	var call externalServerCall
	if errorValue := json.NewDecoder(io.LimitReader(request.Body, externalServerCallLimit)).Decode(&call); errorValue != nil {
		writeExternalServerReply(response, nil, nil, &jsonRPCError{Code: jsonRPCParseError, Message: errorValue.Error()})
		return
	}
	if len(call.ID) == 0 {
		response.WriteHeader(http.StatusAccepted)
		return
	}
	requesterEmail := strings.ToLower(strings.TrimSpace(request.Header.Get(modelladder.RequesterEmailHeader)))
	if requesterEmail == "" {
		writeExternalServerReply(response, call.ID, nil, &jsonRPCError{Code: jsonRPCInvalidRequest, Message: "the call names no requester in " + modelladder.RequesterEmailHeader})
		return
	}
	caller := externalServerCaller{requesterEmail: requesterEmail, server: request.PathValue("server"), language: request.Header.Get(acceptLanguageHeader)}
	result, failure := service.answerExternalServerMethod(request.Context(), caller, call)
	writeExternalServerReply(response, call.ID, result, failure)
}

func (service Service) answerExternalServerMethod(ctx context.Context, caller externalServerCaller, call externalServerCall) (any, *jsonRPCError) {
	switch call.Method {
	case "server/discover":
		return discoveredExternalServer(), nil
	case "initialize":
		return initializedExternalServer(call.Params), nil
	case "ping":
		return map[string]any{}, nil
	case "tools/list":
		return service.listExternalTools(ctx, caller)
	case "tools/call":
		return service.callExternalTool(ctx, caller, call.Params)
	default:
		return nil, &jsonRPCError{Code: jsonRPCMethodNotFound, Message: call.Method + " is not answered here"}
	}
}

func discoveredExternalServer() map[string]any {
	return map[string]any{
		"resultType":        "complete",
		"supportedVersions": []string{externalServerProtocolVersion},
		"capabilities":      map[string]any{"tools": map[string]any{}},
	}
}

func initializedExternalServer(parameters json.RawMessage) map[string]any {
	var asked struct {
		ProtocolVersion string `json:"protocolVersion"`
	}
	json.Unmarshal(parameters, &asked)
	return map[string]any{
		"protocolVersion": firstNonEmpty(asked.ProtocolVersion, externalServerHandshakeVersion),
		"capabilities":    map[string]any{"tools": map[string]any{}},
		"serverInfo":      map[string]string{"name": "internkim", "version": "1"},
	}
}

func writeExternalServerReply(response http.ResponseWriter, id json.RawMessage, result any, failure *jsonRPCError) {
	if len(id) == 0 {
		id = json.RawMessage("null")
	}
	response.Header().Set("Content-Type", "application/json")
	json.NewEncoder(response).Encode(externalServerReply{JSONRPC: "2.0", ID: id, Result: result, Error: failure})
}
