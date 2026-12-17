package externalplugin

import (
	"encoding/json"
	"fmt"
	"maps"
	"slices"
	"strings"
)

var portableFormats = []string{"date-time"}

var schemaMapKeywords = []string{"properties", "patternProperties", "dependentSchemas"}
var schemaKeywords = []string{"additionalProperties", "items", "not", "if", "then", "else", "contains", "propertyNames", "unevaluatedProperties", "unevaluatedItems"}
var schemaListKeywords = []string{"anyOf", "oneOf", "allOf", "prefixItems"}
var definitionKeywords = []string{"$defs", "definitions"}

type SchemaRefusal struct {
	Location string
	Reason   string
}

func (refusal SchemaRefusal) Error() string {
	return fmt.Sprintf("its input schema %s at %s", refusal.Reason, refusal.Location)
}

type schemaAdapter struct {
	root        map[string]any
	adaptations []string
}

func AdaptInputSchema(original json.RawMessage) (json.RawMessage, []string, error) {
	var root map[string]any
	if errorValue := json.Unmarshal(original, &root); errorValue != nil {
		return nil, nil, SchemaRefusal{Location: "#", Reason: "is not a JSON object"}
	}
	if root["type"] != "object" {
		return nil, nil, SchemaRefusal{Location: "#", Reason: "takes something other than an object"}
	}
	adapter := &schemaAdapter{root: root, adaptations: []string{}}
	adapted, errorValue := adapter.adapt(root, "#", nil)
	if errorValue != nil {
		return nil, nil, errorValue
	}
	document, errorValue := json.Marshal(adapted)
	if errorValue != nil {
		return nil, nil, errorValue
	}
	return document, adapter.adaptations, nil
}

func (adapter *schemaAdapter) adapt(node any, location string, referenceStack []string) (any, error) {
	schema, isSchema := node.(map[string]any)
	if !isSchema {
		return node, nil
	}
	if reference, isReference := schema["$ref"].(string); isReference {
		return adapter.inline(schema, reference, location, referenceStack)
	}
	if errorValue := refusalOfKeywords(schema, location); errorValue != nil {
		return nil, errorValue
	}
	adapted := map[string]any{}
	for _, key := range slices.Sorted(maps.Keys(schema)) {
		value, errorValue := adapter.adaptKeyword(key, schema[key], location, referenceStack)
		if errorValue != nil {
			return nil, errorValue
		}
		if value != nil {
			adapted[key] = value
		}
	}
	return adapter.closed(adapted, location)
}

func (adapter *schemaAdapter) adaptKeyword(key string, value any, location string, referenceStack []string) (any, error) {
	at := location + "/" + key
	switch {
	case slices.Contains(definitionKeywords, key):
		adapter.adaptations = append(adapter.adaptations, "dropped "+at+" once every reference into it was inlined")
		return nil, nil
	case key == "format":
		return adapter.portableFormat(value, at), nil
	case slices.Contains(schemaKeywords, key):
		return adapter.adapt(value, at, referenceStack)
	case slices.Contains(schemaListKeywords, key):
		return adapter.adaptList(value, at, referenceStack)
	case slices.Contains(schemaMapKeywords, key):
		return adapter.adaptMap(value, at, referenceStack)
	default:
		return value, nil
	}
}

func (adapter *schemaAdapter) adaptList(value any, location string, referenceStack []string) (any, error) {
	items, isList := value.([]any)
	if !isList {
		return adapter.adapt(value, location, referenceStack)
	}
	adapted := make([]any, 0, len(items))
	for index, item := range items {
		adaptedItem, errorValue := adapter.adapt(item, fmt.Sprintf("%s/%d", location, index), referenceStack)
		if errorValue != nil {
			return nil, errorValue
		}
		adapted = append(adapted, adaptedItem)
	}
	return adapted, nil
}

func (adapter *schemaAdapter) adaptMap(value any, location string, referenceStack []string) (any, error) {
	entries, isMap := value.(map[string]any)
	if !isMap {
		return value, nil
	}
	adapted := map[string]any{}
	for _, name := range slices.Sorted(maps.Keys(entries)) {
		adaptedEntry, errorValue := adapter.adapt(entries[name], location+"/"+escapedPointerToken(name), referenceStack)
		if errorValue != nil {
			return nil, errorValue
		}
		adapted[name] = adaptedEntry
	}
	return adapted, nil
}

func (adapter *schemaAdapter) inline(schema map[string]any, reference string, location string, referenceStack []string) (any, error) {
	if !strings.HasPrefix(reference, "#") {
		return nil, SchemaRefusal{Location: location, Reason: fmt.Sprintf("refers to %q outside itself, which cannot be inlined", reference)}
	}
	if slices.Contains(referenceStack, reference) {
		return nil, SchemaRefusal{Location: location, Reason: fmt.Sprintf("refers to %q inside its own definition, which cannot be inlined", reference)}
	}
	target, isFound := pointedSchema(adapter.root, reference)
	if !isFound {
		return nil, SchemaRefusal{Location: location, Reason: fmt.Sprintf("refers to %q, which names nothing", reference)}
	}
	merged := maps.Clone(target)
	for key, value := range schema {
		if key != "$ref" {
			merged[key] = value
		}
	}
	adapter.adaptations = append(adapter.adaptations, "inlined "+reference+" at "+location)
	return adapter.adapt(merged, location, append(slices.Clone(referenceStack), reference))
}

func (adapter *schemaAdapter) portableFormat(value any, location string) any {
	format, isText := value.(string)
	if isText && slices.Contains(portableFormats, format) {
		return value
	}
	adapter.adaptations = append(adapter.adaptations, fmt.Sprintf("dropped format %v at %s, which not every model provider takes", value, location))
	return nil
}

func (adapter *schemaAdapter) closed(schema map[string]any, location string) (any, error) {
	if !takesAnObject(schema) {
		return schema, nil
	}
	additionalProperties, isPresent := schema["additionalProperties"]
	switch {
	case isPresent && additionalProperties == false:
		return schema, nil
	case !isPresent || additionalProperties == true:
		schema["additionalProperties"] = false
		adapter.adaptations = append(adapter.adaptations, "closed the object at "+location+" to the properties it names")
		return schema, nil
	default:
		return nil, SchemaRefusal{Location: location, Reason: "takes an object of free keys, which a closed schema cannot express"}
	}
}

func refusalOfKeywords(schema map[string]any, location string) error {
	if _, isPresent := schema["const"]; isPresent {
		return SchemaRefusal{Location: location, Reason: "uses const, which not every model provider takes"}
	}
	values, isList := schema["enum"].([]any)
	if !isList {
		return nil
	}
	for _, value := range values {
		if _, isText := value.(string); !isText {
			return SchemaRefusal{Location: location, Reason: "lists an enum value that is not a string, which not every model provider takes"}
		}
	}
	return nil
}

func takesAnObject(schema map[string]any) bool {
	switch kind := schema["type"].(type) {
	case string:
		return kind == "object"
	case []any:
		return slices.Contains(kind, any("object"))
	default:
		return false
	}
}

func pointedSchema(root map[string]any, reference string) (map[string]any, bool) {
	var node any = root
	for _, token := range strings.Split(strings.TrimPrefix(strings.TrimPrefix(reference, "#"), "/"), "/") {
		if token == "" {
			continue
		}
		parent, isMap := node.(map[string]any)
		if !isMap {
			return nil, false
		}
		child, isFound := parent[unescapedPointerToken(token)]
		if !isFound {
			return nil, false
		}
		node = child
	}
	schema, isSchema := node.(map[string]any)
	return schema, isSchema
}

func escapedPointerToken(token string) string {
	return strings.ReplaceAll(strings.ReplaceAll(token, "~", "~0"), "/", "~1")
}

func unescapedPointerToken(token string) string {
	return strings.ReplaceAll(strings.ReplaceAll(token, "~1", "/"), "~0", "~")
}
