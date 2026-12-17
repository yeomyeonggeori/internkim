package externalplugin

import (
	"encoding/json"
	"os"
	"strings"
	"testing"

	"github.com/google/jsonschema-go/jsonschema"
	"github.com/yeomyeonggeori/internkim/pkg/capabilityprotocol"
)

const descriptorSchemaPath = "../../pkg/capabilityprotocol/generated/json-schema/capability-descriptor.schema.json"

func descriptorSchema(t *testing.T) *jsonschema.Resolved {
	t.Helper()
	document, errorValue := os.ReadFile(descriptorSchemaPath)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	var schema jsonschema.Schema
	if errorValue := json.Unmarshal(document, &schema); errorValue != nil {
		t.Fatal(errorValue)
	}
	resolved, errorValue := schema.Resolve(nil)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	return resolved
}

func TestEveryGeneratedDescriptorPassesTheCapabilityDescriptorSchema(t *testing.T) {
	schema := descriptorSchema(t)
	offered := []OfferedServer{{Server: Server{Name: "googlecalendar"}}}
	for _, tool := range calendarTools(t) {
		offered[0].Tools = append(offered[0].Tools, offerTool("googlecalendar", tool))
	}
	accepted, errorValue := Accept(offered, Acceptance{ToolNames: OfferedToolNames(offered), ForcedApprovalToolNames: []string{"googlecalendar__list_calendars"}})
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	for _, tool := range accepted {
		document, _ := json.Marshal(tool.Descriptor)
		var instance map[string]any
		json.Unmarshal(document, &instance)
		if errorValue := schema.Validate(instance); errorValue != nil {
			t.Fatalf("%s: %v", tool.Descriptor.Name, errorValue)
		}
		for _, generated := range []json.RawMessage{tool.Descriptor.InputSchema, tool.Descriptor.InputIntentSchema, tool.Descriptor.OutputSchema} {
			if len(generated) > 0 && !everyObjectIsClosed(t, generated) {
				t.Fatalf("%s carries an open object schema: %s", tool.Descriptor.Name, generated)
			}
		}
	}
}

func TestAToolAsksFirstUnlessItsServerMarksItReadOnly(t *testing.T) {
	for _, testCase := range []struct {
		name             string
		annotations      ToolAnnotations
		isForced         bool
		sideEffect       string
		requiresApproval bool
	}{
		{"read-only", ToolAnnotations{ReadOnlyHint: true}, false, capabilityprotocol.SideEffectRead, false},
		{"read-only an administrator made ask", ToolAnnotations{ReadOnlyHint: true}, true, capabilityprotocol.SideEffectRead, true},
		{"destructive", ToolAnnotations{DestructiveHint: true}, false, capabilityprotocol.SideEffectDestructive, true},
		{"a write that names neither", ToolAnnotations{}, false, capabilityprotocol.SideEffectExternalSend, true},
	} {
		t.Run(testCase.name, func(t *testing.T) {
			tool := Tool{Name: "act", Description: "Act.", InputSchema: json.RawMessage(`{"type":"object","additionalProperties":false,"properties":{"subject":{"type":"string"}}}`), Annotations: testCase.annotations}
			descriptor, errorValue := GenerateDescriptor("scripted", tool, tool.InputSchema, testCase.isForced)
			if errorValue != nil {
				t.Fatal(errorValue)
			}
			if descriptor.Name != "scripted__act" || descriptor.AnsweredBy != capabilityprotocol.AnsweredByExternal {
				t.Fatalf("descriptor names itself %s, answered by %s", descriptor.Name, descriptor.AnsweredBy)
			}
			if descriptor.SideEffect != testCase.sideEffect || descriptor.RequiresApproval != testCase.requiresApproval {
				t.Fatalf("class %s asking %v, want %s asking %v", descriptor.SideEffect, descriptor.RequiresApproval, testCase.sideEffect, testCase.requiresApproval)
			}
		})
	}
}

func TestAToolNameNoModelProviderTakesCannotBeAccepted(t *testing.T) {
	tool := Tool{Name: "send.message", Description: "Send.", InputSchema: json.RawMessage(`{"type":"object","additionalProperties":false}`)}
	offered := offerTool("scripted", tool)
	if !strings.Contains(offered.Refusal, "not a name every model provider takes") {
		t.Fatalf("refusal = %q", offered.Refusal)
	}
	_, errorValue := Accept([]OfferedServer{{Server: Server{Name: "scripted"}, Tools: []OfferedTool{offered}}}, Acceptance{ToolNames: []string{"scripted__send.message"}})
	if errorValue == nil || !strings.Contains(errorValue.Error(), "cannot be accepted") {
		t.Fatalf("error = %v", errorValue)
	}
}

func TestAcceptingAToolNoServerListsNamesTheOnesTheyDo(t *testing.T) {
	offered := []OfferedServer{{Server: Server{Name: "googlecalendar"}, Tools: []OfferedTool{offerTool("googlecalendar", calendarTools(t)["list_events"])}}}
	_, errorValue := Accept(offered, Acceptance{ToolNames: []string{"googlecalendar__delete_everything"}})
	if errorValue == nil || !strings.Contains(errorValue.Error(), "it lists googlecalendar__list_events") {
		t.Fatalf("error = %v", errorValue)
	}
}
