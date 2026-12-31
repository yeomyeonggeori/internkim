package wordsserver

import (
	"os"
	"path/filepath"
)

// CompiledFor is where LiteRT-LM keeps what it compiled from one model for one
// host version. What earlier models and versions left beside it is removed.
func CompiledFor(cachePath string, version string, modelPath string) (string, error) {
	name := version + "-" + filepath.Base(filepath.Dir(modelPath))
	entries, errorValue := os.ReadDir(cachePath)
	if errorValue != nil {
		return "", errorValue
	}
	for _, entry := range entries {
		if entry.Name() == name {
			continue
		}
		if errorValue := os.RemoveAll(filepath.Join(cachePath, entry.Name())); errorValue != nil {
			return "", errorValue
		}
	}
	kept := filepath.Join(cachePath, name)
	return kept, os.MkdirAll(kept, 0o755)
}
