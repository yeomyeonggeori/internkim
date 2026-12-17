package externalplugintest

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
)

const (
	TokenPath        = "/token"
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
	RefreshToken                      string
	AccessTokenLifetimeSeconds        int
	RotatesRefreshTokens              bool
}

type TokenRequest struct {
	RefreshToken string
	ClientID     string
	ClientSecret string
}

type ToolCall struct {
	Name          string
	Authorization string
	Arguments     json.RawMessage
}

type Provider struct {
	Server        *httptest.Server
	script        ProviderScript
	mutex         sync.Mutex
	registrations []map[string]any
	refreshToken  string
	accessTokens  map[string]bool
	tokenRequests []TokenRequest
	toolCalls     []ToolCall
}

func StartProvider(t *testing.T, script ProviderScript) *Provider {
	t.Helper()
	provider := &Provider{script: script, refreshToken: script.RefreshToken, accessTokens: map[string]bool{}}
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

func (provider *Provider) TokenRequests() []TokenRequest {
	provider.mutex.Lock()
	defer provider.mutex.Unlock()
	return append([]TokenRequest{}, provider.tokenRequests...)
}

func (provider *Provider) ToolCalls() []ToolCall {
	provider.mutex.Lock()
	defer provider.mutex.Unlock()
	return append([]ToolCall{}, provider.toolCalls...)
}

func (provider *Provider) answer(response http.ResponseWriter, request *http.Request) {
	switch request.URL.Path {
	case TokenPath:
		provider.answerToken(response, request)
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
		"token_endpoint":                        provider.Server.URL + TokenPath,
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
		Params struct {
			Name      string          `json:"name"`
			Arguments json.RawMessage `json:"arguments"`
		} `json:"params"`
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
	case "tools/call":
		provider.answerToolCall(response, request, message.ID, ToolCall{Name: message.Params.Name, Authorization: request.Header.Get("Authorization"), Arguments: message.Params.Arguments})
	default:
		http.Error(response, "unknown method", http.StatusBadRequest)
	}
}

func (provider *Provider) answerToken(response http.ResponseWriter, request *http.Request) {
	request.ParseForm()
	clientID, clientSecret, hasBasic := request.BasicAuth()
	if !hasBasic {
		clientID = request.PostForm.Get("client_id")
	}
	offered := request.PostForm.Get("refresh_token")
	provider.mutex.Lock()
	defer provider.mutex.Unlock()
	provider.tokenRequests = append(provider.tokenRequests, TokenRequest{RefreshToken: offered, ClientID: clientID, ClientSecret: clientSecret})
	if request.PostForm.Get("grant_type") != "refresh_token" || offered == "" || offered != provider.refreshToken {
		writeJSON(response, http.StatusBadRequest, map[string]string{"error": "invalid_grant"})
		return
	}
	issued := len(provider.tokenRequests)
	accessToken := fmt.Sprintf("scripted-access-%d", issued)
	provider.accessTokens = map[string]bool{accessToken: true}
	answer := map[string]any{"access_token": accessToken, "token_type": "Bearer", "expires_in": provider.script.AccessTokenLifetimeSeconds}
	if provider.script.RotatesRefreshTokens {
		provider.refreshToken = fmt.Sprintf("scripted-refresh-%d", issued)
		answer["refresh_token"] = provider.refreshToken
	}
	writeJSON(response, http.StatusOK, answer)
}

func (provider *Provider) answerToolCall(response http.ResponseWriter, request *http.Request, id int, call ToolCall) {
	provider.mutex.Lock()
	provider.toolCalls = append(provider.toolCalls, call)
	isSignedIn := provider.accessTokens[strings.TrimPrefix(call.Authorization, "Bearer ")]
	provider.mutex.Unlock()
	if request.Header.Get("Mcp-Session-Id") != "scripted-session" {
		http.Error(response, "no session", http.StatusBadRequest)
		return
	}
	if !isSignedIn {
		http.Error(response, "sign in", http.StatusUnauthorized)
		return
	}
	result, _ := json.Marshal(map[string]any{
		"content":           []map[string]string{{"type": "text", "text": "called " + call.Name}},
		"structuredContent": map[string]any{"tool": call.Name, "arguments": call.Arguments},
	})
	provider.writeAnswer(response, id, result)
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
