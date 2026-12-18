package externalplugin

import (
	"go/ast"
	"go/parser"
	"go/token"
	"strconv"
	"testing"
)

const blueclawPluginSkillsSourcePath = "../../.dependency/blueclaw/internal/skill/plugin_skills.go"

func blueclawFunctionStringLiterals(t *testing.T, sourcePath string, functionName string) []string {
	t.Helper()
	parsed, errorValue := parser.ParseFile(token.NewFileSet(), sourcePath, nil, 0)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	for _, declaration := range parsed.Decls {
		function, isFunction := declaration.(*ast.FuncDecl)
		if isFunction && function.Name.Name == functionName {
			return stringLiteralsIn(function.Body)
		}
	}
	t.Fatalf("%s declares no function %s, so this no longer reads how Blueclaw names a plugin's skill", sourcePath, functionName)
	return nil
}

func stringLiteralsIn(node ast.Node) []string {
	literals := []string{}
	ast.Inspect(node, func(inspected ast.Node) bool {
		literal, isLiteral := inspected.(*ast.BasicLit)
		if isLiteral && literal.Kind == token.STRING {
			value, errorValue := strconv.Unquote(literal.Value)
			if errorValue == nil {
				literals = append(literals, value)
			}
		}
		return true
	})
	return literals
}

func TestTheSetupSkillIsAnsweredByTheNameBlueclawGivesAPluginsSkill(t *testing.T) {
	theirs := blueclawFunctionStringLiterals(t, blueclawPluginSkillsSourcePath, "pluginSkillName")
	if len(theirs) != 1 || theirs[0] != skillSearchNameSeparator {
		t.Fatalf("Blueclaw joins a plugin and its skill with %q and install answers %q, so skill_search would not find the setup skill install names", theirs, skillSearchNameSeparator)
	}
}
