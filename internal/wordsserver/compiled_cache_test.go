package wordsserver

import (
	"os"
	"path/filepath"
	"testing"
)

func TestWhatWasCompiledIsKeptForTheSameModelAndVersionAlone(t *testing.T) {
	cache := t.TempDir()
	compiledFor := func(version string, digest string) string {
		path, errorValue := CompiledFor(cache, version, filepath.Join("/store/blobs", digest, "words.litertlm"))
		if errorValue != nil {
			t.Fatal(errorValue)
		}
		return path
	}
	compiled := filepath.Join(compiledFor("1.0.0", "aaaa"), "shaders.bin")
	if errorValue := os.WriteFile(compiled, []byte("x"), 0o644); errorValue != nil {
		t.Fatal(errorValue)
	}

	compiledFor("1.0.0", "aaaa")
	if _, errorValue := os.Stat(compiled); errorValue != nil {
		t.Fatalf("the same model would be compiled again: %v", errorValue)
	}

	for _, next := range [][2]string{{"1.0.1", "aaaa"}, {"1.0.1", "bbbb"}} {
		compiledFor(next[0], next[1])
		if left, _ := os.ReadDir(cache); len(left) != 1 {
			t.Fatalf("%v left %v behind", next, left)
		}
	}
}
