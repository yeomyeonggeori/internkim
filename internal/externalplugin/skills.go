package externalplugin

import (
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"

	"github.com/yeomyeonggeori/internkim/internal/blueclawworkspace"
)

const (
	SkillsDirectoryName    = "skills"
	SkillDocumentFileName  = "SKILL.md"
	SkillToolReferencesKey = ExtensionNamespace + ".tool-references"
	frontmatterDelimiter   = "---"
)

var directoryNamePattern = regexp.MustCompile(`^[a-z0-9]+(-[a-z0-9]+)*$`)

type Skill struct {
	Name           string
	ToolReferences []string
}

func ReadSkills(pluginPath string) ([]Skill, error) {
	documentPaths, errorValue := filepath.Glob(filepath.Join(pluginPath, SkillsDirectoryName, "*", SkillDocumentFileName))
	if errorValue != nil {
		return nil, errorValue
	}
	skills := make([]Skill, 0, len(documentPaths))
	for _, documentPath := range documentPaths {
		skill, errorValue := readSkill(documentPath)
		if errorValue != nil {
			return nil, errorValue
		}
		skills = append(skills, skill)
	}
	return skills, nil
}

func SkillNames(skills []Skill) []string {
	names := make([]string, 0, len(skills))
	for _, skill := range skills {
		names = append(names, skill.Name)
	}
	return names
}

func ExternalToolsNamed(skills []Skill, servers []Server) []string {
	named := []string{}
	for _, skill := range skills {
		for _, reference := range skill.ToolReferences {
			if isToolOfAny(reference, servers) && !slices.Contains(named, reference) {
				named = append(named, reference)
			}
		}
	}
	return named
}

func isToolOfAny(toolName string, servers []Server) bool {
	return slices.ContainsFunc(servers, func(server Server) bool {
		return strings.HasPrefix(toolName, ToolName(server.Name, ""))
	})
}

func readSkill(documentPath string) (Skill, error) {
	name := filepath.Base(filepath.Dir(documentPath))
	if !isDirectoryName(name) {
		return Skill{}, fmt.Errorf("%s: a skill's directory is its name, lowercase letters, digits and single hyphens, at most 64", documentPath)
	}
	document, errorValue := os.ReadFile(documentPath)
	if errorValue != nil {
		return Skill{}, errorValue
	}
	if errorValue := blueclawworkspace.CheckSkillDocumentBudget(document); errorValue != nil {
		return Skill{}, fmt.Errorf("%s %w", documentPath, errorValue)
	}
	return Skill{Name: name, ToolReferences: toolReferencesIn(frontmatterBlock(document))}, nil
}

func frontmatterBlock(document []byte) string {
	normalized := strings.ReplaceAll(string(document), "\r\n", "\n")
	rest, isOpened := strings.CutPrefix(normalized, frontmatterDelimiter+"\n")
	if !isOpened {
		return ""
	}
	block, _, _ := strings.Cut(rest, "\n"+frontmatterDelimiter)
	return block
}

func toolReferencesIn(frontmatter string) []string {
	references := []string{}
	isReadingList := false
	for _, line := range strings.Split(frontmatter, "\n") {
		trimmed := strings.TrimSpace(line)
		if item, isItem := strings.CutPrefix(trimmed, "- "); isItem && isReadingList {
			references = append(references, strings.Fields(unquoted(item))...)
			continue
		}
		key, value, _ := strings.Cut(trimmed, ":")
		isReadingList = key == SkillToolReferencesKey && strings.TrimSpace(value) == ""
		if key == SkillToolReferencesKey {
			references = append(references, strings.Fields(unquoted(value))...)
		}
	}
	return references
}

func unquoted(value string) string {
	return strings.Trim(strings.TrimSpace(value), `"'`)
}

func isDirectoryName(name string) bool {
	return len(name) <= 64 && directoryNamePattern.MatchString(name)
}
