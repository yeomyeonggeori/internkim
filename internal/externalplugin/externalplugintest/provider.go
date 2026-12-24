package externalplugintest

import (
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync"
	"testing"
)

const (
	AuthorizationPath    = "/authorize"
	TokenPath            = "/token"
	RevocationPath       = "/revoke"
	ServerPath           = "/mcp/v1"
	RegistrationPath     = "/register"
	ScriptedClientID     = "client-from-registration"
	ScriptedClientSecret = "registered-secret"
	ScriptedRefreshToken = "scripted-refresh-token"
	ScriptedRequestState = "scripted-request-state"
)

// MCP 2026-07-28 schema: MissingRequiredClientCapabilityError.
const missingClientCapability = -32021

type ProviderScript struct {
	ToolList                          json.RawMessage
	IsProtected                       bool
	IsClientMetadataDocumentSupported bool
	HasRegistration                   bool
	AnswersInEventStream              bool
	RefreshToken                      string
	AccessTokenLifetimeSeconds        int
	RotatesRefreshTokens              bool
	AsksBeforeCarryingOut             json.RawMessage
	IssuerInResourceMetadata          func(issuer string) string
	IssuerInServerMetadata            func(issuer string) string
}

type TokenRequest struct {
	RefreshToken string
	ClientID     string
	ClientSecret string
}

type ToolCall struct {
	Name           string
	Authorization  string
	Language       string
	Arguments      json.RawMessage
	InputResponses json.RawMessage
	RequestState   string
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
	consents      map[string]Consent
	revocations   []Revocation
}

type Consent struct {
	ClientID    string
	RedirectURI string
	Scope       string
	State       string
	Challenge   string
	Parameters  url.Values
}

type Revocation struct {
	ClientID string
	Token    string
}

func StartProvider(t *testing.T, script ProviderScript) *Provider {
	t.Helper()
	provider := &Provider{script: script, refreshToken: script.RefreshToken, accessTokens: map[string]bool{}, consents: map[string]Consent{}}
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
	case RevocationPath:
		provider.answerRevocation(response, request)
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
		"authorization_servers": []string{writtenIssuer(provider.script.IssuerInResourceMetadata, provider.Server.URL)},
		"scopes_supported":      []string{"scripted.read", "scripted.write", "scripted.everything"},
	})
}

func (provider *Provider) answerAuthorizationServer(response http.ResponseWriter) {
	metadata := map[string]any{
		"issuer":                                writtenIssuer(provider.script.IssuerInServerMetadata, provider.Server.URL),
		"authorization_endpoint":                provider.Server.URL + AuthorizationPath,
		"token_endpoint":                        provider.Server.URL + TokenPath,
		"revocation_endpoint":                   provider.Server.URL + RevocationPath,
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
	writeJSON(response, http.StatusCreated, map[string]any{"client_id": ScriptedClientID, "client_secret": ScriptedClientSecret})
}

type serverMessage struct {
	ID     int    `json:"id"`
	Method string `json:"method"`
	Params struct {
		Name           string          `json:"name"`
		Arguments      json.RawMessage `json:"arguments"`
		InputResponses json.RawMessage `json:"inputResponses"`
		RequestState   string          `json:"requestState"`
		Capabilities   struct {
			Elicitation json.RawMessage `json:"elicitation"`
		} `json:"capabilities"`
		Meta struct {
			ClientCapabilities struct {
				Elicitation *struct {
					Form *struct{} `json:"form"`
				} `json:"elicitation"`
			} `json:"io.modelcontextprotocol/clientCapabilities"`
		} `json:"_meta"`
	} `json:"params"`
}

func (provider *Provider) answerMCP(response http.ResponseWriter, request *http.Request) {
	var message serverMessage
	body, _ := io.ReadAll(request.Body)
	if json.Unmarshal(body, &message) != nil {
		http.Error(response, "invalid message", http.StatusBadRequest)
		return
	}
	call := ToolCall{
		Name:           message.Params.Name,
		Authorization:  request.Header.Get("Authorization"),
		Language:       request.Header.Get("Accept-Language"),
		Arguments:      message.Params.Arguments,
		InputResponses: message.Params.InputResponses,
		RequestState:   message.Params.RequestState,
	}
	if provider.script.AsksBeforeCarryingOut != nil {
		provider.answerStatelessly(response, message, call)
		return
	}
	switch message.Method {
	case "initialize":
		if message.Params.Capabilities.Elicitation != nil {
			http.Error(response, "a session was promised answers nothing here gives while a call is held open", http.StatusBadRequest)
			return
		}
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
		if request.Header.Get("Mcp-Session-Id") != "scripted-session" {
			http.Error(response, "no session", http.StatusBadRequest)
			return
		}
		provider.answerToolCall(response, message.ID, call)
	default:
		http.Error(response, "unknown method", http.StatusBadRequest)
	}
}

func (provider *Provider) answerToken(response http.ResponseWriter, request *http.Request) {
	request.ParseForm()
	client := clientOf(request)
	if request.PostForm.Get("grant_type") == "authorization_code" {
		provider.answerCodeExchange(response, request, client)
		return
	}
	provider.answerRefresh(response, request, client)
}

func (provider *Provider) answerRefresh(response http.ResponseWriter, request *http.Request, client TokenRequest) {
	offered := request.PostForm.Get("refresh_token")
	provider.mutex.Lock()
	defer provider.mutex.Unlock()
	provider.tokenRequests = append(provider.tokenRequests, TokenRequest{RefreshToken: offered, ClientID: client.ClientID, ClientSecret: client.ClientSecret})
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

func (provider *Provider) answerCodeExchange(response http.ResponseWriter, request *http.Request, client TokenRequest) {
	provider.mutex.Lock()
	defer provider.mutex.Unlock()
	code := request.PostForm.Get("code")
	consent, isIssued := provider.consents[code]
	delete(provider.consents, code)
	if !isIssued || consent.ClientID != client.ClientID || consent.RedirectURI != request.PostForm.Get("redirect_uri") || !provesTheChallenge(request.PostForm.Get("code_verifier"), consent.Challenge) {
		writeJSON(response, http.StatusBadRequest, map[string]string{"error": "invalid_grant"})
		return
	}
	provider.refreshToken = ScriptedRefreshToken
	writeJSON(response, http.StatusOK, map[string]any{"access_token": "scripted-access-from-code", "token_type": "Bearer", "expires_in": 3600, "refresh_token": ScriptedRefreshToken})
}

func (provider *Provider) answerRevocation(response http.ResponseWriter, request *http.Request) {
	request.ParseForm()
	client := clientOf(request)
	provider.mutex.Lock()
	provider.revocations = append(provider.revocations, Revocation{ClientID: client.ClientID, Token: request.PostForm.Get("token")})
	provider.mutex.Unlock()
	response.WriteHeader(http.StatusOK)
}

func (provider *Provider) Consent(t *testing.T, authorizationAddress string) (code string, consent Consent) {
	t.Helper()
	address, errorValue := url.Parse(authorizationAddress)
	if errorValue != nil || address.Scheme+"://"+address.Host+address.Path != provider.Server.URL+AuthorizationPath {
		t.Fatalf("the person was sent to %s, not to %s", authorizationAddress, provider.Server.URL+AuthorizationPath)
	}
	query := address.Query()
	if query.Get("response_type") != "code" || query.Get("code_challenge_method") != "S256" {
		t.Fatalf("the authorization address asks for no PKCE code: %s", authorizationAddress)
	}
	consent = Consent{
		ClientID:    query.Get("client_id"),
		RedirectURI: query.Get("redirect_uri"),
		Scope:       query.Get("scope"),
		State:       query.Get("state"),
		Challenge:   query.Get("code_challenge"),
		Parameters:  query,
	}
	provider.mutex.Lock()
	defer provider.mutex.Unlock()
	code = fmt.Sprintf("scripted-code-%d", len(provider.consents)+len(provider.tokenRequests)+1)
	provider.consents[code] = consent
	return code, consent
}

func (provider *Provider) Revocations() []Revocation {
	provider.mutex.Lock()
	defer provider.mutex.Unlock()
	return append([]Revocation{}, provider.revocations...)
}

func clientOf(request *http.Request) TokenRequest {
	escapedID, escapedSecret, hasBasic := request.BasicAuth()
	if !hasBasic {
		return TokenRequest{ClientID: request.PostForm.Get("client_id")}
	}
	clientID, _ := url.QueryUnescape(escapedID)
	clientSecret, _ := url.QueryUnescape(escapedSecret)
	return TokenRequest{ClientID: clientID, ClientSecret: clientSecret}
}

func provesTheChallenge(verifier string, challenge string) bool {
	digest := sha256.Sum256([]byte(verifier))
	return verifier != "" && base64.RawURLEncoding.EncodeToString(digest[:]) == challenge
}

func (provider *Provider) answerStatelessly(response http.ResponseWriter, message serverMessage, call ToolCall) {
	switch {
	case message.Method == "server/discover":
		provider.writeAnswer(response, message.ID, json.RawMessage(`{"resultType":"complete","supportedVersions":["2026-07-28"],"capabilities":{"tools":{}}}`))
	case message.Method != "tools/call":
		http.Error(response, "unknown method", http.StatusBadRequest)
	case message.Params.Meta.ClientCapabilities.Elicitation == nil || message.Params.Meta.ClientCapabilities.Elicitation.Form == nil:
		writeJSON(response, http.StatusBadRequest, map[string]any{"jsonrpc": "2.0", "id": message.ID, "error": map[string]any{
			"code":    missingClientCapability,
			"message": "This action requires user confirmation, which this client does not support.",
		}})
	case call.RequestState == "":
		provider.recordToolCall(call)
		question, _ := json.Marshal(map[string]any{"resultType": "input_required", "inputRequests": provider.script.AsksBeforeCarryingOut, "requestState": ScriptedRequestState})
		provider.writeAnswer(response, message.ID, question)
	default:
		provider.answerToolCall(response, message.ID, call)
	}
}

func (provider *Provider) recordToolCall(call ToolCall) (isSignedIn bool) {
	provider.mutex.Lock()
	defer provider.mutex.Unlock()
	provider.toolCalls = append(provider.toolCalls, call)
	return provider.accessTokens[strings.TrimPrefix(call.Authorization, "Bearer ")]
}

func (provider *Provider) answerToolCall(response http.ResponseWriter, id int, call ToolCall) {
	if !provider.recordToolCall(call) {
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

func writtenIssuer(write func(issuer string) string, issuer string) string {
	if write == nil {
		return issuer
	}
	return write(issuer)
}

func writeJSON(response http.ResponseWriter, status int, value any) {
	response.Header().Set("Content-Type", "application/json")
	response.WriteHeader(status)
	json.NewEncoder(response).Encode(value)
}
