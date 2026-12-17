package externalplugin

import (
	"reflect"
	"strings"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/blueclawworkspace"
)

func readServersOf(t *testing.T, servers string) ([]Server, error) {
	t.Helper()
	directory := pluginDirectory(t, map[string]string{"mcp.json": serverConfigurationDocument(servers)})
	return ReadServers(directory, blueclawworkspace.PluginSchemaWithServerExtensionsURL)
}

func TestAServerReadsItsScopesAndAuthorizationParametersFromOurExtensionAlone(t *testing.T) {
	servers, errorValue := readServersOf(t, `"calendar":{"type":"streamable-http","url":"https://calendar.example.com/mcp","extensions":{
		"kim.intern":{"oauth":{"scopes":["calendar.events"],"authorizationParameters":{"access_type":"offline"}}},
		"com.example.other":{"anything":true}}}`)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	expected := []Server{{
		Name:  "calendar",
		URL:   "https://calendar.example.com/mcp",
		OAuth: ServerOAuth{Scopes: []string{"calendar.events"}, AuthorizationParameters: map[string]string{"access_type": "offline"}},
	}}
	if !reflect.DeepEqual(servers, expected) {
		t.Fatalf("servers = %+v, want %+v", servers, expected)
	}
}

func TestAServerTheCompanysComputerCannotReachRefusesTheInstallNamingIt(t *testing.T) {
	for _, testCase := range []struct {
		name    string
		servers string
		refusal string
	}{
		{"a stdio server", `"local-tools":{"type":"stdio","command":"./run"}`, "server local-tools: is a \"stdio\" server"},
		{"a legacy sse server", `"stream":{"type":"sse","url":"https://stream.example.com/sse"}`, "server stream: is a \"sse\" server"},
		{"a plain http address", `"plain":{"type":"streamable-http","url":"http://plain.example.com/mcp"}`, "server plain: is at \"http://plain.example.com/mcp\""},
		{"headers", `"keyed":{"type":"streamable-http","url":"https://keyed.example.com/mcp","headers":{"X-Key":"k"}}`, "server keyed: names headers"},
		{"a field the spec does not define", `"odd":{"type":"streamable-http","url":"https://odd.example.com/mcp","oauth":{}}`, "server odd: json: unknown field \"oauth\""},
		{"an unknown key in our extension", `"odd":{"type":"streamable-http","url":"https://odd.example.com/mcp","extensions":{"kim.intern":{"scope":"x"}}}`, "extensions[\"kim.intern\"]"},
		{"a name that would split a tool name", `"two__parts":{"type":"streamable-http","url":"https://two.example.com/mcp"}`, "server two__parts:"},
	} {
		t.Run(testCase.name, func(t *testing.T) {
			_, errorValue := readServersOf(t, testCase.servers)
			if errorValue == nil || !strings.Contains(errorValue.Error(), testCase.refusal) {
				t.Fatalf("error = %v, want one containing %q", errorValue, testCase.refusal)
			}
		})
	}
}

func TestServerExtensionsNeedTheSpecVersionThatDefinesThem(t *testing.T) {
	directory := pluginDirectory(t, map[string]string{"mcp.json": `{"$schema":"https://agent-plugins.org/schemas/1.0.0/mcp.schema.json","mcpServers":{
		"calendar":{"type":"streamable-http","url":"https://calendar.example.com/mcp","extensions":{"kim.intern":{}}}}}`})
	_, errorValue := ReadServers(directory, blueclawworkspace.PluginSchemaURL)
	if errorValue == nil || !strings.Contains(errorValue.Error(), "carries extensions") {
		t.Fatalf("error = %v, want a refusal of extensions under 1.0.0", errorValue)
	}
}

func TestTheServerConfigurationTargetsTheSpecVersionThePluginDoes(t *testing.T) {
	directory := pluginDirectory(t, map[string]string{"mcp.json": serverConfigurationDocument("")})
	_, errorValue := ReadServers(directory, blueclawworkspace.PluginSchemaURL)
	if errorValue == nil || !strings.Contains(errorValue.Error(), "names schema") {
		t.Fatalf("error = %v, want a version mismatch", errorValue)
	}
}

func TestAPluginWithoutServersInstallsItsSkillsAlone(t *testing.T) {
	directory := pluginDirectory(t, map[string]string{
		"plugin.json":              pluginManifestDocument,
		"skills/greeting/SKILL.md": "---\nname: greeting\n---\n",
	})
	plugin, errorValue := ReadPlugin(directory)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	if len(plugin.Servers) != 0 || !reflect.DeepEqual(plugin.Skills, []string{"greeting"}) {
		t.Fatalf("plugin = %+v", plugin)
	}
}

func TestASkillOverThePromptBudgetRefusesTheInstall(t *testing.T) {
	directory := pluginDirectory(t, map[string]string{
		"plugin.json":          pluginManifestDocument,
		"skills/long/SKILL.md": strings.Repeat("line\n", blueclawworkspace.MaximumSkillDocumentLines+1),
	})
	_, errorValue := ReadPlugin(directory)
	if errorValue == nil || !strings.Contains(errorValue.Error(), "lines") {
		t.Fatalf("error = %v, want the line budget", errorValue)
	}
}
