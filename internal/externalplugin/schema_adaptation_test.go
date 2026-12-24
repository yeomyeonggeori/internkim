package externalplugin

import (
	"encoding/json"
	"errors"
	"strings"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/externalplugin/externalplugintest"
)

func calendarTools(t *testing.T) map[string]Tool {
	t.Helper()
	var page struct {
		Tools []Tool `json:"tools"`
	}
	if errorValue := json.Unmarshal(externalplugintest.CalendarToolList, &page); errorValue != nil {
		t.Fatal(errorValue)
	}
	tools := map[string]Tool{}
	for _, tool := range page.Tools {
		tools[tool.Name] = tool
	}
	return tools
}

func TestCalendarsCreateEventIsAdaptedIntoASchemaEveryProviderTakes(t *testing.T) {
	original := calendarTools(t)["create_event"].InputSchema
	adapted, adaptations, errorValue := AdaptInputSchema(original)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	for _, forbidden := range []string{`"$ref"`, `"$defs"`, `"int32"`} {
		if strings.Contains(string(adapted), forbidden) {
			t.Fatalf("the adapted schema still carries %s", forbidden)
		}
	}
	if !everyObjectIsClosed(t, adapted) {
		t.Fatalf("the adapted schema leaves an object open: %s", adapted)
	}
	for _, expected := range []string{"inlined #/$defs/Attendee at #/properties/attendees/items", "dropped #/$defs once every reference into it was inlined"} {
		if !containsAdaptation(adaptations, expected) {
			t.Fatalf("adaptations %q do not list %q", adaptations, expected)
		}
	}
	if !strings.Contains(string(original), `"$ref"`) {
		t.Fatal("adapting the schema changed the original it was given")
	}
}

func TestTheAdaptedSchemaStillTakesWhatTheOriginalTook(t *testing.T) {
	adapted, _, errorValue := AdaptInputSchema(calendarTools(t)["create_event"].InputSchema)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	var schema struct {
		Properties map[string]struct {
			Items struct {
				Properties map[string]json.RawMessage `json:"properties"`
			} `json:"items"`
		} `json:"properties"`
	}
	json.Unmarshal(adapted, &schema)
	if _, hasEmail := schema.Properties["attendees"].Items.Properties["email"]; !hasEmail {
		t.Fatalf("an attendee lost its email once inlined: %s", adapted)
	}
}

func TestASchemaThatCannotBeInlinedRefusesItsTool(t *testing.T) {
	for _, testCase := range []struct {
		name   string
		schema string
		reason string
	}{
		{"a recursive reference", `{"type":"object","properties":{"node":{"$ref":"#/$defs/Node"}},"$defs":{"Node":{"type":"object","properties":{"child":{"$ref":"#/$defs/Node"}}}}}`, "inside its own definition"},
		{"a remote reference", `{"type":"object","properties":{"place":{"$ref":"https://example.com/place.json"}}}`, "outside itself"},
		{"a reference to nothing", `{"type":"object","properties":{"place":{"$ref":"#/$defs/Missing"}}}`, "names nothing"},
		{"const", `{"type":"object","properties":{"kind":{"const":"event"}}}`, "uses const"},
		{"a numeric enum", `{"type":"object","properties":{"level":{"type":"integer","enum":[1,2]}}}`, "not a string"},
		{"an object of free keys", `{"type":"object","properties":{"labels":{"type":"object","additionalProperties":{"type":"string"}}}}`, "free keys"},
	} {
		t.Run(testCase.name, func(t *testing.T) {
			_, _, errorValue := AdaptInputSchema(json.RawMessage(testCase.schema))
			var refusal SchemaRefusal
			if !errors.As(errorValue, &refusal) || !strings.Contains(refusal.Reason, testCase.reason) {
				t.Fatalf("error = %v, want a refusal saying %q", errorValue, testCase.reason)
			}
		})
	}
}

func TestAPropertyNamedLikeAKeywordIsLeftAlone(t *testing.T) {
	adapted, adaptations, errorValue := AdaptInputSchema(json.RawMessage(`{"type":"object","additionalProperties":false,"properties":{"format":{"type":"string"},"const":{"type":"string"}}}`))
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	if len(adaptations) != 0 || !strings.Contains(string(adapted), `"format":{"type":"string"}`) {
		t.Fatalf("adapted = %s, adaptations = %q", adapted, adaptations)
	}
}

func containsAdaptation(adaptations []string, expected string) bool {
	for _, adaptation := range adaptations {
		if adaptation == expected {
			return true
		}
	}
	return false
}

func everyObjectIsClosed(t *testing.T, document json.RawMessage) bool {
	t.Helper()
	var value any
	if errorValue := json.Unmarshal(document, &value); errorValue != nil {
		t.Fatal(errorValue)
	}
	return objectsAreClosed(value)
}

func objectsAreClosed(value any) bool {
	switch node := value.(type) {
	case []any:
		for _, item := range node {
			if !objectsAreClosed(item) {
				return false
			}
		}
	case map[string]any:
		if takesAnObject(node) && node["additionalProperties"] != false {
			return false
		}
		for _, child := range node {
			if !objectsAreClosed(child) {
				return false
			}
		}
	}
	return true
}
