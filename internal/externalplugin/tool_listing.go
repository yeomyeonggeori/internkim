package externalplugin

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"
	"strings"
)

const (
	mcpProtocolVersion       = "2025-06-18"
	mcpSessionHeader         = "Mcp-Session-Id"
	mcpProtocolVersionHeader = "MCP-Protocol-Version"
	maximumServerAnswerBytes = 8 << 20
	maximumToolListPages     = 32
)

type Tool struct {
	Name        string          `json:"name"`
	Description string          `json:"description"`
	InputSchema json.RawMessage `json:"inputSchema"`
	Annotations ToolAnnotations `json:"annotations"`
}

type ToolAnnotations struct {
	Title           string `json:"title"`
	ReadOnlyHint    bool   `json:"readOnlyHint"`
	DestructiveHint bool   `json:"destructiveHint"`
}

type rpcRequest struct {
	JSONRPC string `json:"jsonrpc"`
	ID      int    `json:"id,omitempty"`
	Method  string `json:"method"`
	Params  any    `json:"params,omitempty"`
}

type rpcAnswer struct {
	ID     int             `json:"id"`
	Result json.RawMessage `json:"result"`
	Error  *struct {
		Code    int    `json:"code"`
		Message string `json:"message"`
	} `json:"error"`
}

type toolListPage struct {
	Tools      []Tool `json:"tools"`
	NextCursor string `json:"nextCursor"`
}

var ErrUnauthorized = errors.New("the server answers only a signed-in caller (401)")

type mcpSession struct {
	httpClient      *http.Client
	serverURL       string
	accessToken     string
	sessionID       string
	protocolVersion string
	nextID          int
}

func ListTools(ctx context.Context, httpClient *http.Client, serverURL string) ([]Tool, error) {
	session := &mcpSession{httpClient: httpClient, serverURL: serverURL}
	if errorValue := session.initialize(ctx); errorValue != nil {
		return nil, fmt.Errorf("%s: initialize: %w", serverURL, errorValue)
	}
	tools, errorValue := session.listTools(ctx)
	if errorValue != nil {
		return nil, fmt.Errorf("%s: tools/list: %w", serverURL, errorValue)
	}
	return tools, nil
}

func CallTool(ctx context.Context, httpClient *http.Client, serverURL string, accessToken string, toolName string, arguments json.RawMessage) (json.RawMessage, error) {
	session := &mcpSession{httpClient: httpClient, serverURL: serverURL, accessToken: accessToken}
	if errorValue := session.initialize(ctx); errorValue != nil {
		return nil, fmt.Errorf("%s: initialize: %w", serverURL, errorValue)
	}
	if len(bytes.TrimSpace(arguments)) == 0 || bytes.Equal(bytes.TrimSpace(arguments), []byte("null")) {
		arguments = json.RawMessage("{}")
	}
	result, errorValue := session.call(ctx, "tools/call", map[string]any{"name": toolName, "arguments": arguments})
	if errorValue != nil {
		return nil, fmt.Errorf("%s: tools/call %s: %w", serverURL, toolName, errorValue)
	}
	return result, nil
}

func (session *mcpSession) initialize(ctx context.Context) error {
	result, errorValue := session.call(ctx, "initialize", map[string]any{
		"protocolVersion": mcpProtocolVersion,
		"capabilities":    map[string]any{},
		"clientInfo":      map[string]string{"name": "internkim", "version": "1"},
	})
	if errorValue != nil {
		return errorValue
	}
	var initialized struct {
		ProtocolVersion string `json:"protocolVersion"`
	}
	if errorValue := json.Unmarshal(result, &initialized); errorValue != nil {
		return errorValue
	}
	session.protocolVersion = initialized.ProtocolVersion
	return session.notify(ctx, "notifications/initialized")
}

func (session *mcpSession) listTools(ctx context.Context) ([]Tool, error) {
	tools := []Tool{}
	cursor := ""
	for range maximumToolListPages {
		parameters := map[string]string{}
		if cursor != "" {
			parameters["cursor"] = cursor
		}
		result, errorValue := session.call(ctx, "tools/list", parameters)
		if errorValue != nil {
			return nil, errorValue
		}
		var page toolListPage
		if errorValue := json.Unmarshal(result, &page); errorValue != nil {
			return nil, errorValue
		}
		tools = append(tools, page.Tools...)
		if page.NextCursor == "" {
			return tools, nil
		}
		cursor = page.NextCursor
	}
	return nil, fmt.Errorf("the list ran past %d pages", maximumToolListPages)
}

func (session *mcpSession) call(ctx context.Context, method string, parameters any) (json.RawMessage, error) {
	session.nextID++
	response, errorValue := session.post(ctx, rpcRequest{JSONRPC: "2.0", ID: session.nextID, Method: method, Params: parameters})
	if errorValue != nil {
		return nil, errorValue
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return nil, refusalOf(response)
	}
	if sessionID := response.Header.Get(mcpSessionHeader); sessionID != "" {
		session.sessionID = sessionID
	}
	answer, errorValue := answerOf(response, session.nextID)
	if errorValue != nil {
		return nil, errorValue
	}
	if answer.Error != nil {
		return nil, fmt.Errorf("the server answered error %d: %s", answer.Error.Code, answer.Error.Message)
	}
	return answer.Result, nil
}

func (session *mcpSession) notify(ctx context.Context, method string) error {
	response, errorValue := session.post(ctx, rpcRequest{JSONRPC: "2.0", Method: method})
	if errorValue != nil {
		return errorValue
	}
	defer response.Body.Close()
	io.Copy(io.Discard, io.LimitReader(response.Body, maximumServerAnswerBytes))
	if response.StatusCode >= http.StatusBadRequest {
		return refusalOf(response)
	}
	return nil
}

func (session *mcpSession) post(ctx context.Context, message rpcRequest) (*http.Response, error) {
	body, errorValue := json.Marshal(message)
	if errorValue != nil {
		return nil, errorValue
	}
	request, errorValue := http.NewRequestWithContext(ctx, http.MethodPost, session.serverURL, bytes.NewReader(body))
	if errorValue != nil {
		return nil, errorValue
	}
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Accept", "application/json, text/event-stream")
	if session.sessionID != "" {
		request.Header.Set(mcpSessionHeader, session.sessionID)
	}
	if session.accessToken != "" {
		request.Header.Set("Authorization", "Bearer "+session.accessToken)
	}
	if session.protocolVersion != "" {
		request.Header.Set(mcpProtocolVersionHeader, session.protocolVersion)
	}
	return session.httpClient.Do(request)
}

func refusalOf(response *http.Response) error {
	answer, _ := io.ReadAll(io.LimitReader(response.Body, 2048))
	if response.StatusCode == http.StatusUnauthorized {
		return fmt.Errorf("%w: it lists its tools only to a signed-in caller", ErrUnauthorized)
	}
	return fmt.Errorf("the server answered %d: %s", response.StatusCode, strings.TrimSpace(string(answer)))
}

func answerOf(response *http.Response, id int) (rpcAnswer, error) {
	body := io.LimitReader(response.Body, maximumServerAnswerBytes)
	mediaType, _, _ := mime.ParseMediaType(response.Header.Get("Content-Type"))
	if mediaType == "text/event-stream" {
		return answerInEventStream(body, id)
	}
	var answer rpcAnswer
	if errorValue := json.NewDecoder(body).Decode(&answer); errorValue != nil {
		return rpcAnswer{}, errorValue
	}
	return answer, nil
}

func answerInEventStream(body io.Reader, id int) (rpcAnswer, error) {
	scanner := bufio.NewScanner(body)
	scanner.Buffer(make([]byte, 64<<10), maximumServerAnswerBytes)
	var data strings.Builder
	for scanner.Scan() {
		line := scanner.Text()
		if value, isData := strings.CutPrefix(line, "data:"); isData {
			data.WriteString(strings.TrimPrefix(value, " "))
			continue
		}
		if line != "" || data.Len() == 0 {
			continue
		}
		var answer rpcAnswer
		if json.Unmarshal([]byte(data.String()), &answer) == nil && answer.ID == id {
			return answer, nil
		}
		data.Reset()
	}
	if errorValue := scanner.Err(); errorValue != nil {
		return rpcAnswer{}, errorValue
	}
	var answer rpcAnswer
	if data.Len() > 0 && json.Unmarshal([]byte(data.String()), &answer) == nil && answer.ID == id {
		return answer, nil
	}
	return rpcAnswer{}, fmt.Errorf("the event stream ended without an answer to request %d", id)
}
