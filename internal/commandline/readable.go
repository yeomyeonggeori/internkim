package commandline

import (
	"encoding/json"
	"strings"
)

func (call Call) Readable(output string) string {
	fields := call.program().OmittedFields
	trimmed := strings.TrimSpace(output)
	lastLine := lastLineOf(trimmed)
	var envelope map[string]json.RawMessage
	if len(fields) == 0 || json.Unmarshal([]byte(lastLine), &envelope) != nil {
		return output
	}
	isOmitted := false
	for _, field := range fields {
		isOmitted = withoutField(envelope, strings.Split(field, ".")) || isOmitted
	}
	if !isOmitted {
		return output
	}
	readable, _ := json.Marshal(envelope)
	return strings.TrimSuffix(trimmed, lastLine) + string(readable)
}

func withoutField(document map[string]json.RawMessage, path []string) bool {
	value, isPresent := document[path[0]]
	if !isPresent {
		return false
	}
	if len(path) == 1 {
		delete(document, path[0])
		return true
	}
	var inner map[string]json.RawMessage
	if json.Unmarshal(value, &inner) != nil || !withoutField(inner, path[1:]) {
		return false
	}
	document[path[0]], _ = json.Marshal(inner)
	return true
}
