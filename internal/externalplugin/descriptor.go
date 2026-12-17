package externalplugin

import (
	"encoding/json"
	"fmt"
	"regexp"
	"strings"

	"github.com/yeomyeonggeori/internkim/pkg/capabilityprotocol"
)

const (
	ToolNameSeparator          = "__"
	maximumModelToolNameLength = 64
	externalPrivacyClass       = "requester_external"
	externalAnswerSchema       = `{"type":"object","additionalProperties":false}`
)

var publisherToolNamePattern = regexp.MustCompile(`^[A-Za-z0-9_-]+$`)

func ToolName(serverName string, toolName string) string {
	return serverName + ToolNameSeparator + toolName
}

func SideEffectClassOf(annotations ToolAnnotations) string {
	switch {
	case annotations.ReadOnlyHint:
		return capabilityprotocol.SideEffectRead
	case annotations.DestructiveHint:
		return capabilityprotocol.SideEffectDestructive
	default:
		return capabilityprotocol.SideEffectExternalSend
	}
}

func GenerateDescriptor(serverName string, tool Tool, inputSchema json.RawMessage, isForcedApproval bool) (capabilityprotocol.Descriptor, error) {
	name := ToolName(serverName, tool.Name)
	if !publisherToolNamePattern.MatchString(tool.Name) || len(name) > maximumModelToolNameLength {
		return capabilityprotocol.Descriptor{}, fmt.Errorf("%s is not a name every model provider takes: letters, digits, _ and -, at most %d with its server's prefix", name, maximumModelToolNameLength)
	}
	sideEffect := SideEffectClassOf(tool.Annotations)
	descriptor := capabilityprotocol.Descriptor{
		Name:               name,
		CanonicalName:      name,
		Namespace:          serverName,
		AnsweredBy:         capabilityprotocol.AnsweredByExternal,
		ModelName:          name,
		ModelVisibility:    capabilityprotocol.ModelVisibilityVisible,
		ModelVisible:       true,
		Description:        descriptionOf(tool),
		Version:            "1",
		PrivacyClass:       externalPrivacyClass,
		EstimatedLatency:   "medium",
		InputSchema:        inputSchema,
		InputIntentSchema:  intentSchemaOf(inputSchema, sideEffect),
		OutputSchema:       json.RawMessage(externalAnswerSchema),
		InputSchemaStrict:  true,
		OutputSchemaStrict: true,
		ResultContract:     &capabilityprotocol.ToolResultContract{Schema: json.RawMessage(externalAnswerSchema), Effects: []capabilityprotocol.ResourceEffectContract{}},
		PolicyResource:     "tool:" + name,
		SideEffectClass:    sideEffect,
		SideEffect:         sideEffect,
		RequiresApproval:   sideEffect != capabilityprotocol.SideEffectRead || isForcedApproval,
		Availability:       capabilityprotocol.AvailabilityMetadata{State: capabilityprotocol.CapabilityAvailable},
		Idempotency:        capabilityprotocol.IdempotencyMetadata{Scope: "operation"},
	}
	if errorValue := capabilityprotocol.ValidateDescriptor(descriptor); errorValue != nil {
		return capabilityprotocol.Descriptor{}, fmt.Errorf("%s: %w", name, errorValue)
	}
	return descriptor, nil
}

func descriptionOf(tool Tool) string {
	for _, candidate := range []string{tool.Description, tool.Annotations.Title, tool.Name} {
		if trimmed := strings.TrimSpace(candidate); trimmed != "" {
			return trimmed
		}
	}
	return ""
}

func intentSchemaOf(inputSchema json.RawMessage, sideEffect string) json.RawMessage {
	if sideEffect == capabilityprotocol.SideEffectRead {
		return nil
	}
	var schema struct {
		Properties json.RawMessage `json:"properties"`
	}
	json.Unmarshal(inputSchema, &schema)
	properties := schema.Properties
	if len(properties) == 0 {
		properties = json.RawMessage("{}")
	}
	intent, _ := json.Marshal(map[string]any{"type": "object", "properties": properties, "additionalProperties": false})
	return intent
}
