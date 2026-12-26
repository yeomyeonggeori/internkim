package commandline

import (
	"encoding/json"
	"fmt"
	"slices"
	"strings"
)

type outlineNode struct {
	Role          string
	Name          string
	Value         json.RawMessage
	Description   string
	States        []string
	Ref           string
	ChildrenCount int
	Children      []outlineNode
	Rest          map[string]json.RawMessage
}

var fieldsNoReaderNeeds = []string{"native_id", "available_actions"}

func (node *outlineNode) UnmarshalJSON(document []byte) error {
	var known struct {
		Role          string          `json:"role"`
		Name          string          `json:"name"`
		Value         json.RawMessage `json:"value"`
		Description   string          `json:"description"`
		States        []string        `json:"states"`
		Ref           string          `json:"ref_id"`
		ChildrenCount int             `json:"children_count"`
		Children      []outlineNode   `json:"children"`
	}
	if errorValue := json.Unmarshal(document, &known); errorValue != nil {
		return errorValue
	}
	rest, errorValue := fieldsBeside(document, slices.Concat(fieldsNoReaderNeeds, []string{"role", "name", "value", "description", "states", "ref_id", "children_count", "children"}))
	*node = outlineNode{Role: known.Role, Name: known.Name, Value: known.Value, Description: known.Description, States: known.States, Ref: known.Ref, ChildrenCount: known.ChildrenCount, Children: known.Children, Rest: rest}
	return errorValue
}

func fieldsBeside(document []byte, known []string) (map[string]json.RawMessage, error) {
	var fields map[string]json.RawMessage
	errorValue := json.Unmarshal(document, &fields)
	for _, name := range known {
		delete(fields, name)
	}
	return fields, errorValue
}

func (node outlineNode) saysSomething() bool {
	return node.Name != "" || node.value() != "" || node.Description != "" || node.Ref != "" || node.ChildrenCount > 0 || len(node.Rest) > 0
}

func (node outlineNode) value() string {
	value := string(node.Value)
	if value == "null" || value == `""` || value == quoted(node.Name) {
		return ""
	}
	return value
}

func (node outlineNode) lines(depth int) []string {
	lines := []string{}
	if node.saysSomething() {
		lines = append(lines, strings.Repeat("  ", depth)+node.line())
		depth++
	}
	for _, child := range node.Children {
		lines = append(lines, child.lines(depth)...)
	}
	return lines
}

func (node outlineNode) line() string {
	words := []string{node.Role}
	if node.Name != "" {
		words = append(words, quoted(node.Name))
	}
	if value := node.value(); value != "" {
		words = append(words, "= "+value)
	}
	if node.Description != "" && node.Description != node.Name {
		words = append(words, "("+node.Description+")")
	}
	if len(node.States) > 0 {
		words = append(words, "["+strings.Join(node.States, ", ")+"]")
	}
	if node.ChildrenCount > 0 {
		words = append(words, fmt.Sprintf("children_count=%d", node.ChildrenCount))
	}
	if len(node.Rest) > 0 {
		words = append(words, compactJSON(node.Rest))
	}
	if node.Ref != "" {
		words = append(words, node.Ref)
	}
	return strings.Join(words, " ")
}

func quoted(text string) string {
	return compactJSON(text)
}

func compactJSON(value any) string {
	var written strings.Builder
	encoder := json.NewEncoder(&written)
	encoder.SetEscapeHTML(false)
	_ = encoder.Encode(value)
	return strings.TrimSpace(written.String())
}

type windowListed struct {
	ID          string `json:"id"`
	Application string `json:"app_name"`
	Title       string `json:"title"`
	IsFocused   bool   `json:"is_focused"`
	IsMinimized bool   `json:"minimized"`
	IsVisible   *bool  `json:"visible"`
	Bounds      struct {
		X      float64 `json:"x"`
		Y      float64 `json:"y"`
		Width  float64 `json:"width"`
		Height float64 `json:"height"`
	} `json:"bounds"`
}

func (window windowListed) line() string {
	line := fmt.Sprintf("%s %s %s at %.0f,%.0f size %.0fx%.0f", window.ID, window.Application, quoted(window.Title), window.Bounds.X, window.Bounds.Y, window.Bounds.Width, window.Bounds.Height)
	for _, state := range []struct {
		name   string
		isTrue bool
	}{{"focused", window.IsFocused}, {"minimized", window.IsMinimized}, {"hidden", window.IsVisible != nil && !*window.IsVisible}} {
		if state.isTrue {
			line += " " + state.name
		}
	}
	return line
}

const presentationOfAnAppWithoutWindows = "background"

type appListed struct {
	Name         string `json:"name"`
	Presentation string `json:"presentation"`
}

func outlineOf(output string) (string, bool) {
	var envelope struct {
		OK      bool            `json:"ok"`
		Command string          `json:"command"`
		Data    json.RawMessage `json:"data"`
	}
	if json.Unmarshal([]byte(lastLineOf(output)), &envelope) != nil || !envelope.OK {
		return "", false
	}
	switch envelope.Command {
	case "list-windows":
		return windowsOutlined(envelope.Data)
	case "list-apps":
		return appsOutlined(envelope.Data)
	default:
		return treeOutlined(envelope.Data)
	}
}

func windowsOutlined(document json.RawMessage) (string, bool) {
	var windows []windowListed
	if json.Unmarshal(document, &windows) != nil {
		return "", false
	}
	if len(windows) == 0 {
		return "no windows", true
	}
	lines := make([]string, 0, len(windows))
	for _, window := range windows {
		lines = append(lines, window.line())
	}
	return strings.Join(lines, "\n"), true
}

func appsOutlined(document json.RawMessage) (string, bool) {
	var listed struct {
		Apps []appListed `json:"apps"`
	}
	if json.Unmarshal(document, &listed) != nil || listed.Apps == nil {
		return "", false
	}
	shown, unseen := []string{}, []string{}
	for _, app := range listed.Apps {
		if app.Presentation == presentationOfAnAppWithoutWindows {
			unseen = append(unseen, app.Name)
			continue
		}
		shown = append(shown, app.Name)
	}
	return "running: " + eachOnce(shown) + "\nrunning in the background: " + eachOnce(unseen), true
}

func eachOnce(names []string) string {
	slices.Sort(names)
	return strings.Join(slices.Compact(names), ", ")
}

func treeOutlined(document json.RawMessage) (string, bool) {
	var data struct {
		Application string       `json:"app"`
		SnapshotID  string       `json:"snapshot_id"`
		IsComplete  *bool        `json:"complete"`
		Tree        *outlineNode `json:"tree"`
		Window      struct {
			ID    string `json:"id"`
			Title string `json:"title"`
		} `json:"window"`
	}
	if json.Unmarshal(document, &data) != nil || data.Tree == nil {
		return "", false
	}
	rest, _ := fieldsBeside(document, []string{"app", "snapshot_id", "complete", "tree", "window", "ref_count", "elapsed_ms", "matched_selector"})
	lines := []string{strings.TrimSpace(fmt.Sprintf("snapshot %s %s %s %s", data.SnapshotID, data.Application, data.Window.ID, data.Window.Title))}
	if data.IsComplete != nil && !*data.IsComplete {
		lines = append(lines, "complete=false: part of this window was not read, so something missing here may still be there")
	}
	if len(rest) > 0 {
		lines = append(lines, compactJSON(rest))
	}
	return strings.Join(append(lines, data.Tree.lines(0)...), "\n"), true
}
