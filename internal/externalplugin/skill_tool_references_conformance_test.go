package externalplugin

import (
	"go/ast"
	"go/parser"
	"go/token"
	"strconv"
	"testing"
)

const (
	blueclawSkillLoaderSourcePath      = "../../.dependency/blueclaw/internal/skill/skill_loader.go"
	blueclawExternalToolNameSourcePath = "../../.dependency/blueclaw/internal/capability/external_tool_name.go"
)

func blueclawStringConstant(t *testing.T, sourcePath string, name string) string {
	t.Helper()
	parsed, errorValue := parser.ParseFile(token.NewFileSet(), sourcePath, nil, 0)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	for _, declaration := range parsed.Decls {
		general, isGeneral := declaration.(*ast.GenDecl)
		if !isGeneral || general.Tok != token.CONST {
			continue
		}
		for _, specification := range general.Specs {
			if value, isDeclared := stringLiteralNamed(specification, name); isDeclared {
				return value
			}
		}
	}
	t.Fatalf("%s declares no string literal %s, so this no longer reads Blueclaw's key", sourcePath, name)
	return ""
}

func stringLiteralNamed(specification ast.Spec, name string) (string, bool) {
	valueSpecification, isValue := specification.(*ast.ValueSpec)
	if !isValue || len(valueSpecification.Names) != len(valueSpecification.Values) {
		return "", false
	}
	for index, declared := range valueSpecification.Names {
		literal, isLiteral := valueSpecification.Values[index].(*ast.BasicLit)
		if declared.Name != name || !isLiteral || literal.Kind != token.STRING {
			continue
		}
		value, errorValue := strconv.Unquote(literal.Value)
		return value, errorValue == nil
	}
	return "", false
}

func TestInstallReadsTheToolsASkillNamesUnderTheKeyBlueclawReads(t *testing.T) {
	theirs := blueclawStringConstant(t, blueclawSkillLoaderSourcePath, "vendorToolReferencesKey")
	if theirs != SkillToolReferencesKey {
		t.Fatalf("Blueclaw reads a skill's tools under %q and install under %q, so a plugin's default tools are not the ones its skills need", theirs, SkillToolReferencesKey)
	}
}

func TestAnExternalToolIsNamedTheWayBlueclawTellsOneApart(t *testing.T) {
	theirs := blueclawStringConstant(t, blueclawExternalToolNameSourcePath, "externalToolNameSeparator")
	if theirs != ToolNameSeparator {
		t.Fatalf("Blueclaw tells an external server's tool by %q and install names one with %q, so its runs would be remembered and learned from", theirs, ToolNameSeparator)
	}
}
