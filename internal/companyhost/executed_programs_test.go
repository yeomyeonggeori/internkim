package companyhost

import (
	"go/ast"
	"go/parser"
	"go/token"
	"path/filepath"
	"strings"
	"testing"
)

const hostMainDirectory = "../../cmd/internkim-host"

func TestNoCallSiteNamesAProgramByStringLiteral(t *testing.T) {
	for _, directory := range []string{".", hostMainDirectory} {
		files := parseProductionFiles(t, directory)
		for path, file := range files {
			ast.Inspect(file, func(node ast.Node) bool {
				call, isCall := node.(*ast.CallExpr)
				if !isCall {
					return true
				}
				if literal, isLiteral := programArgument(call); isLiteral {
					t.Errorf("%s starts %s by a string literal; name it with a constant in blueclaw.HostProgramsTheLinuxHostExecutes so the dependency table accounts for it", path, literal)
				}
				return true
			})
		}
	}
}

func parseProductionFiles(t *testing.T, directory string) map[string]*ast.File {
	t.Helper()
	paths, errorValue := filepath.Glob(filepath.Join(directory, "*.go"))
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	files := map[string]*ast.File{}
	for _, path := range paths {
		if strings.HasSuffix(path, "_test.go") || strings.HasSuffix(path, "platform_macos.go") {
			continue
		}
		file, errorValue := parser.ParseFile(token.NewFileSet(), path, nil, 0)
		if errorValue != nil {
			t.Fatal(errorValue)
		}
		files[path] = file
	}
	return files
}

var programArgumentPosition = map[string]int{"Run": 0, "Output": 0, "Stream": 0, "Command": 0, "CommandContext": 1}

func programArgument(call *ast.CallExpr) (string, bool) {
	selector, isSelector := call.Fun.(*ast.SelectorExpr)
	if !isSelector {
		return "", false
	}
	position, isProgramCall := programArgumentPosition[selector.Sel.Name]
	if !isProgramCall {
		return "", false
	}
	if len(call.Args) <= position {
		return "", false
	}
	literal, isLiteral := call.Args[position].(*ast.BasicLit)
	if !isLiteral || literal.Kind != token.STRING {
		return "", false
	}
	return literal.Value, true
}
