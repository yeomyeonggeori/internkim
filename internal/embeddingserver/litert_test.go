package embeddingserver

import (
	"os"
	"path/filepath"
	"testing"
)

func TestAnEarlierRunsCacheIsNotKeptBesideTheNextOnes(t *testing.T) {
	directory := t.TempDir()
	if errorValue := os.WriteFile(filepath.Join(directory, "model_1_cache.bin"), []byte("x"), 0o644); errorValue != nil {
		t.Fatal(errorValue)
	}
	if errorValue := os.MkdirAll(filepath.Join(directory, "nested", "deeper"), 0o755); errorValue != nil {
		t.Fatal(errorValue)
	}

	if errorValue := emptyDirectory(directory); errorValue != nil {
		t.Fatal(errorValue)
	}

	if left, errorValue := os.ReadDir(directory); errorValue != nil || len(left) != 0 {
		t.Fatalf("%v is left: %v", left, errorValue)
	}
}

func TestALibraryThatIsNotThereIsNamed(t *testing.T) {
	missing := filepath.Join(t.TempDir(), "liblitert-lm")
	if _, errorValue := LiteRTOpener(LiteRTConfiguration{LibraryPath: missing}); errorValue == nil {
		t.Fatal("a library that is not there was loaded")
	}
}
