//go:build llmeval

package llmbackend

import (
	"context"
	"encoding/json"
	"slices"
	"strings"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

const sampleDirectoryListing = `{"repository":"https://git.example.com/directory","commit":"` + "0123456789abcdef0123456789abcdef01234567" + `","count":3,"plugins":[` +
	`{"name":"sample-calendar","displayName":"Sample Calendar","description":"Book meetings on a sample calendar.","version":"0.2.0","path":"plugins/sample-calendar","installedVersion":null},` +
	`{"name":"sample-notes","displayName":"Sample Notes","description":"Keep meeting notes.","version":"1.0.0","path":"plugins/sample-notes","installedVersion":null},` +
	`{"name":"sample-ledger","displayName":"Sample Ledger","description":"Record expenses in a sample ledger.","version":"1.0.0","path":"plugins/sample-ledger","installedVersion":null}]}`

func TestOpenRouterLiveInstallsThePluginAnAdministratorNamesInKorean(t *testing.T) {
	backend, _ := liveOpenRouterBackendFromEnv(t)
	descriptors := capabilities.DefaultToolDescriptors()
	pluginTools := []capabilities.Descriptor{}
	for _, name := range []string{"plugin_directory_list", "plugin_add", "plugin_update", "plugin_list", "plugin_delete"} {
		pluginTools = append(pluginTools, findLiveDescriptor(t, descriptors, name))
	}
	request := StructuredRequest{
		Messages: []Message{
			{Role: "user", Content: "샘플 캘린더 플러그인 깔아줘"},
			{Role: "assistant", Content: `{"action":"continue","toolName":"plugin_directory_list","toolInput":{}}`},
			{Role: "user", Content: "plugin_directory_list answered: " + sampleDirectoryListing},
		},
		StructuredOutputSchema: StructuredOutputSchema{
			Name:               "bluecollar_agent_turn_action",
			Document:           testActionSchemaForDescriptors(t, pluginTools),
			IsStrictlyEnforced: true,
		},
	}
	response, errorValue := backend.CompleteStructured(context.Background(), request)
	if errorValue != nil {
		t.Fatalf("live tool call failed: %v", errorValue)
	}
	requireInstallByNameOnly(t, response.Content)
}

func requireInstallByNameOnly(t *testing.T, content string) {
	t.Helper()
	var action struct {
		ToolName  string                     `json:"toolName"`
		ToolInput map[string]json.RawMessage `json:"toolInput"`
	}
	if errorValue := json.Unmarshal([]byte(content), &action); errorValue != nil {
		t.Fatalf("could not parse action %q: %v", content, errorValue)
	}
	var pluginHint string
	json.Unmarshal(action.ToolInput["pluginHint"], &pluginHint)
	if action.ToolName != "plugin_add" || !slices.Contains([]string{"sample-calendar", "Sample Calendar"}, strings.TrimSpace(pluginHint)) {
		t.Fatalf("expected plugin_add naming sample-calendar, got %s", content)
	}
	for field, value := range action.ToolInput {
		if field != "pluginHint" && strings.TrimSpace(string(value)) != "null" {
			t.Fatalf("plugin_add was given %s, which the directory finds by itself: %s", field, content)
		}
	}
}
