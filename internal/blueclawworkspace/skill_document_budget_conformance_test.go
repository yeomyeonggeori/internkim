package blueclawworkspace

import (
	"go/ast"
	"go/parser"
	"go/token"
	"strconv"
	"testing"
)

const blueclawPluginSkillsSourcePath = "../../.dependency/blueclaw/internal/skill/plugin_skills.go"

func blueclawIntegerConstants(t *testing.T, sourcePath string) map[string]int {
	t.Helper()
	parsed, errorValue := parser.ParseFile(token.NewFileSet(), sourcePath, nil, 0)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	constants := map[string]int{}
	for _, declaration := range parsed.Decls {
		general, isGeneral := declaration.(*ast.GenDecl)
		if !isGeneral || general.Tok != token.CONST {
			continue
		}
		for _, specification := range general.Specs {
			for name, value := range integerLiteralsOf(specification) {
				constants[name] = value
			}
		}
	}
	return constants
}

func integerLiteralsOf(specification ast.Spec) map[string]int {
	literals := map[string]int{}
	valueSpecification, isValue := specification.(*ast.ValueSpec)
	if !isValue || len(valueSpecification.Names) != len(valueSpecification.Values) {
		return literals
	}
	for index, name := range valueSpecification.Names {
		literal, isLiteral := valueSpecification.Values[index].(*ast.BasicLit)
		if !isLiteral || literal.Kind != token.INT {
			continue
		}
		if value, errorValue := strconv.Atoi(literal.Value); errorValue == nil {
			literals[name.Name] = value
		}
	}
	return literals
}

func TestBlueclawReadsAPluginSkillUnderTheBudgetInstallHoldsItTo(t *testing.T) {
	theirs := blueclawIntegerConstants(t, blueclawPluginSkillsSourcePath)
	for name, ours := range map[string]int{
		"maximumDocumentBytes": MaximumSkillDocumentBytes,
		"maximumDocumentLines": MaximumSkillDocumentLines,
	} {
		value, isDeclared := theirs[name]
		if !isDeclared {
			t.Fatalf("%s declares no integer literal %s, so this no longer reads Blueclaw's budget", blueclawPluginSkillsSourcePath, name)
		}
		if value != ours {
			t.Fatalf("Blueclaw reads a plugin skill up to %s %d and install holds it to %d, so a skill one side takes the other refuses", name, value, ours)
		}
	}
}
