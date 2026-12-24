package externalplugin

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

const maximumToolListPages = 32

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

func ListTools(ctx context.Context, httpClient *http.Client, serverURL string) ([]Tool, error) {
	session, errorValue := connect(ctx, httpClient, ServerAccess{URL: serverURL})
	if errorValue != nil {
		return nil, fmt.Errorf("listing its tools: %w", errorValue)
	}
	defer session.Close()
	listed, errorValue := listEveryPage(ctx, session)
	if errorValue != nil {
		return nil, fmt.Errorf("%s: listing its tools: %w", serverURL, errorValue)
	}
	return toolsOf(listed)
}

func listEveryPage(ctx context.Context, session *mcp.ClientSession) ([]*mcp.Tool, error) {
	listed := []*mcp.Tool{}
	parameters := &mcp.ListToolsParams{}
	for range maximumToolListPages {
		page, errorValue := session.ListTools(ctx, parameters)
		if errorValue != nil {
			return nil, errorValue
		}
		listed = append(listed, page.Tools...)
		if page.NextCursor == "" {
			return listed, nil
		}
		parameters = &mcp.ListToolsParams{Cursor: page.NextCursor}
	}
	return nil, fmt.Errorf("the list ran past %d pages", maximumToolListPages)
}

func toolsOf(listed []*mcp.Tool) ([]Tool, error) {
	document, errorValue := json.Marshal(listed)
	if errorValue != nil {
		return nil, errorValue
	}
	tools := []Tool{}
	return tools, json.Unmarshal(document, &tools)
}
