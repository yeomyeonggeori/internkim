package externalplugin

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

type ToolCall struct {
	Name           string               `json:"name"`
	Arguments      json.RawMessage      `json:"arguments"`
	InputResponses mcp.InputResponseMap `json:"inputResponses"`
	RequestState   string               `json:"requestState"`
}

func CallTool(ctx context.Context, httpClient *http.Client, access ServerAccess, call ToolCall) (*mcp.CallToolResult, error) {
	session, errorValue := connect(ctx, httpClient, access)
	if errorValue != nil {
		return nil, fmt.Errorf("calling %s: %w", call.Name, errorValue)
	}
	defer session.Close()
	result, errorValue := session.CallTool(ctx, &mcp.CallToolParams{
		Name:           call.Name,
		Arguments:      argumentsOf(call),
		InputResponses: call.InputResponses,
		RequestState:   call.RequestState,
	})
	if errorValue != nil {
		return nil, fmt.Errorf("%s: calling %s: %w", access.URL, call.Name, errorValue)
	}
	return result, nil
}

func argumentsOf(call ToolCall) json.RawMessage {
	written := bytes.TrimSpace(call.Arguments)
	if len(written) == 0 || bytes.Equal(written, []byte("null")) {
		return json.RawMessage("{}")
	}
	return written
}
