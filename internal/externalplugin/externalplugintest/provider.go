package externalplugintest

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
)

const (
	ServerPath       = "/mcp/v1"
	RegistrationPath = "/register"
	ScriptedClientID = "client-from-registration"
)

type ProviderScript struct {
	ToolList                          json.RawMessage
	IsProtected                       bool
	IsClientMetadataDocumentSupported bool
	HasRegistration                   bool
	AnswersInEventStream              bool
}

type Provider struct {
	Server        *httptest.Server
	script        ProviderScript
	mutex         sync.Mutex
	registrations []map[string]any
}

func StartProvider(t *testing.T, script ProviderScript) *Provider {
	t.Helper()
	provider := &Provider{script: script}
	provider.Server = httptest.NewTLSServer(http.HandlerFunc(provider.answer))
	t.Cleanup(provider.Server.Close)
	return provider
}

func (provider *Provider) ServerURL() string {
	return provider.Server.URL + ServerPath
}

func (provider *Provider) TokenEndpointHost() string {
	return strings.Split(strings.TrimPrefix(provider.Server.URL, "https://"), ":")[0]
}

func (provider *Provider) Registrations() []map[string]any {
	provider.mutex.Lock()
	defer provider.mutex.Unlock()
	return append([]map[string]any{}, provider.registrations...)
}

func (provider *Provider) answer(response http.ResponseWriter, request *http.Request) {
	switch request.URL.Path {
	case ServerPath:
		provider.answerMCP(response, request)
	case "/.well-known/oauth-protected-resource" + ServerPath:
		provider.answerProtectedResource(response)
	case "/.well-known/oauth-authorization-server":
		provider.answerAuthorizationServer(response)
	case RegistrationPath:
		provider.answerRegistration(response, request)
	default:
		http.NotFound(response, request)
	}
}

func (provider *Provider) answerProtectedResource(response http.ResponseWriter) {
	if !provider.script.IsProtected {
		http.Error(response, "not found", http.StatusNotFound)
		return
	}
	writeJSON(response, http.StatusOK, map[string]any{
		"resource":              provider.ServerURL(),
		"authorization_servers": []string{provider.Server.URL},
		"scopes_supported":      []string{"scripted.read", "scripted.write", "scripted.everything"},
	})
}

func (provider *Provider) answerAuthorizationServer(response http.ResponseWriter) {
	metadata := map[string]any{
		"issuer":                                provider.Server.URL,
		"authorization_endpoint":                provider.Server.URL + "/authorize",
		"token_endpoint":                        provider.Server.URL + "/token",
		"revocation_endpoint":                   provider.Server.URL + "/revoke",
		"code_challenge_methods_supported":      []string{"S256"},
		"client_id_metadata_document_supported": provider.script.IsClientMetadataDocumentSupported,
	}
	if provider.script.HasRegistration {
		metadata["registration_endpoint"] = provider.Server.URL + RegistrationPath
	}
	writeJSON(response, http.StatusOK, metadata)
}

func (provider *Provider) answerRegistration(response http.ResponseWriter, request *http.Request) {
	var registration map[string]any
	if json.NewDecoder(request.Body).Decode(&registration) != nil {
		http.Error(response, "invalid registration", http.StatusBadRequest)
		return
	}
	provider.mutex.Lock()
	provider.registrations = append(provider.registrations, registration)
	provider.mutex.Unlock()
	writeJSON(response, http.StatusCreated, map[string]any{"client_id": ScriptedClientID, "client_secret": "registered-secret"})
}

func (provider *Provider) answerMCP(response http.ResponseWriter, request *http.Request) {
	var message struct {
		ID     int    `json:"id"`
		Method string `json:"method"`
	}
	body, _ := io.ReadAll(request.Body)
	if json.Unmarshal(body, &message) != nil {
		http.Error(response, "invalid message", http.StatusBadRequest)
		return
	}
	switch message.Method {
	case "initialize":
		response.Header().Set("Mcp-Session-Id", "scripted-session")
		provider.writeAnswer(response, message.ID, json.RawMessage(`{"protocolVersion":"2025-06-18","capabilities":{"tools":{}},"serverInfo":{"name":"scripted","version":"1"}}`))
	case "notifications/initialized":
		response.WriteHeader(http.StatusAccepted)
	case "tools/list":
		if request.Header.Get("Mcp-Session-Id") != "scripted-session" {
			http.Error(response, "no session", http.StatusBadRequest)
			return
		}
		provider.writeAnswer(response, message.ID, provider.script.ToolList)
	default:
		http.Error(response, "unknown method", http.StatusBadRequest)
	}
}

func (provider *Provider) writeAnswer(response http.ResponseWriter, id int, result json.RawMessage) {
	answer, _ := json.Marshal(map[string]any{"jsonrpc": "2.0", "id": id, "result": result})
	if !provider.script.AnswersInEventStream {
		response.Header().Set("Content-Type", "application/json")
		response.Write(answer)
		return
	}
	response.Header().Set("Content-Type", "text/event-stream")
	response.Write([]byte("event: message\ndata: " + string(answer) + "\n\n"))
}

func writeJSON(response http.ResponseWriter, status int, value any) {
	response.Header().Set("Content-Type", "application/json")
	response.WriteHeader(status)
	json.NewEncoder(response).Encode(value)
}
