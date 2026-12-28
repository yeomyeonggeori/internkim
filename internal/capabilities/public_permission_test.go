package capabilities

import (
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"testing"
)

const descriptorSchemaPath = "../../pkg/capabilityprotocol/generated/json-schema/capability-descriptor.schema.json"

func canonicalSideEffectClasses(t *testing.T) []string {
	t.Helper()
	document, errorValue := os.ReadFile(filepath.FromSlash(descriptorSchemaPath))
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	var schema struct {
		Properties struct {
			SideEffectClass struct {
				Enum []string `json:"enum"`
			} `json:"sideEffectClass"`
		} `json:"properties"`
	}
	if errorValue := json.Unmarshal(document, &schema); errorValue != nil {
		t.Fatal(errorValue)
	}
	if len(schema.Properties.SideEffectClass.Enum) == 0 {
		t.Fatalf("%s names no side effect class", descriptorSchemaPath)
	}
	return schema.Properties.SideEffectClass.Enum
}

func TestEverySideEffectClassReachesAPermission(t *testing.T) {
	for _, sideEffectClass := range canonicalSideEffectClasses(t) {
		if permission := PublicPermissionFor(sideEffectClass); !slices.Contains(PublicPermissions(), permission) {
			t.Errorf("%s reaches %q, which is not a permission", sideEffectClass, permission)
		}
	}
}

func TestPublicPermissionIsClosedByDefault(t *testing.T) {
	for sideEffectClass, expected := range map[string]string{
		"read":             PublicPermissionRead,
		"computation":      PublicPermissionRead,
		"workspace_write":  PublicPermissionWrite,
		"external_write":   PublicPermissionWrite,
		"external_send":    PublicPermissionWrite,
		"external_publish": PublicPermissionWrite,
		"connect":          PublicPermissionWrite,
		"approval":         PublicPermissionWrite,
		"local_file":       PublicPermissionWrite,
		"platform_reply":   PublicPermissionWrite,
		"destructive":      PublicPermissionDelete,
		"mystery_class":    PublicPermissionDelete,
		"":                 PublicPermissionDelete,
	} {
		if permission := PublicPermissionFor(sideEffectClass); permission != expected {
			t.Errorf("%q asks for %q, want %q", sideEffectClass, permission, expected)
		}
	}
}

func TestPublicPermissionsAreALadder(t *testing.T) {
	for _, testCase := range []struct {
		held    []string
		asked   string
		reaches bool
	}{
		{[]string{PublicPermissionDelete}, PublicPermissionWrite, true},
		{[]string{PublicPermissionRead, PublicPermissionWrite}, PublicPermissionWrite, true},
		{[]string{PublicPermissionRead, PublicPermissionWrite}, PublicPermissionDelete, false},
		{[]string{PublicPermissionRead}, PublicPermissionRead, true},
		{[]string{"destructive", "admin"}, PublicPermissionRead, false},
		{nil, PublicPermissionRead, false},
	} {
		if reaches := ReachesPublicPermission(testCase.held, testCase.asked); reaches != testCase.reaches {
			t.Errorf("%v reaches %s = %v, want %v", testCase.held, testCase.asked, reaches, testCase.reaches)
		}
	}
}

func TestAHeldCallIsAnsweredOnlyByWhoeverCouldRunIt(t *testing.T) {
	deletion := AwaitedCall{IsAwaiting: true, ToolName: "message_delete", SideEffectClass: "destructive"}
	question := AwaitedCall{IsAwaiting: true, ToolName: "ask_input", SideEffectClass: "approval"}
	unnamed := AwaitedCall{IsAwaiting: true, ToolName: "message_delete"}

	for _, testCase := range []struct {
		awaited    AwaitedCall
		permission string
		mayAnswer  bool
	}{
		{deletion, PublicPermissionWrite, false},
		{deletion, PublicPermissionDelete, true},
		{question, PublicPermissionWrite, true},
		{unnamed, PublicPermissionWrite, false},
		{AwaitedCall{}, PublicPermissionWrite, true},
	} {
		if mayAnswer := testCase.awaited.MayBeAnsweredWith([]string{testCase.permission}); mayAnswer != testCase.mayAnswer {
			t.Errorf("%+v answered with %s = %v, want %v", testCase.awaited, testCase.permission, mayAnswer, testCase.mayAnswer)
		}
	}
}
