package externalplugin

import (
	"fmt"
	"os"
	"path/filepath"
	"regexp"

	"github.com/yeomyeonggeori/internkim/internal/blueclawworkspace"
)

const (
	SkillsDirectoryName   = "skills"
	SkillDocumentFileName = "SKILL.md"
)

var directoryNamePattern = regexp.MustCompile(`^[a-z0-9]+(-[a-z0-9]+)*$`)

func ReadSkillNames(pluginPath string) ([]string, error) {
	documentPaths, errorValue := filepath.Glob(filepath.Join(pluginPath, SkillsDirectoryName, "*", SkillDocumentFileName))
	if errorValue != nil {
		return nil, errorValue
	}
	names := make([]string, 0, len(documentPaths))
	for _, documentPath := range documentPaths {
		name, errorValue := skillNameOf(documentPath)
		if errorValue != nil {
			return nil, errorValue
		}
		names = append(names, name)
	}
	return names, nil
}

func skillNameOf(documentPath string) (string, error) {
	name := filepath.Base(filepath.Dir(documentPath))
	if !isDirectoryName(name) {
		return "", fmt.Errorf("%s: a skill's directory is its name, lowercase letters, digits and single hyphens, at most 64", documentPath)
	}
	document, errorValue := os.ReadFile(documentPath)
	if errorValue != nil {
		return "", errorValue
	}
	if errorValue := blueclawworkspace.CheckSkillDocumentBudget(document); errorValue != nil {
		return "", fmt.Errorf("%s %w", documentPath, errorValue)
	}
	return name, nil
}

func isDirectoryName(name string) bool {
	return len(name) <= 64 && directoryNamePattern.MatchString(name)
}
