package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/hostassets"
	"github.com/yeomyeonggeori/internkim/internal/runtime/blueclaw"
)

func TestTheSpeechServerServesEachModelFromItsBlobOnLoopbackAndLoadsItLazily(t *testing.T) {
	modelPaths := map[string]string{
		blueclaw.SpeechSynthesisModelID:   "/store/blobs/a/supertonic-3-f16.gguf",
		blueclaw.SpeechRecognitionModelID: "/store/blobs/b/cohere-transcribe-2.0-nano-q8_0.gguf",
	}

	configuration, errorValue := speechServerConfigurationFor(modelPaths, blueclaw.SpeechListenAddress, "linux", 6)
	if errorValue != nil {
		t.Fatal(errorValue)
	}

	document, _ := json.Marshal(configuration)
	written := map[string]any{}
	_ = json.Unmarshal(document, &written)
	for key, expected := range map[string]any{
		"host": "127.0.0.1", "port": 18096.0, "backend": "cpu", "threads": 6.0,
		"lazy_load": true, "idle_unload_ms": 600000.0, "ui": false,
	} {
		if written[key] != expected {
			t.Errorf("%s is %v, not %v: %s", key, written[key], expected, document)
		}
	}
	for _, entry := range configuration.Models {
		if entry.Path != modelPaths[entry.ID] {
			t.Errorf("%s is served from %q", entry.ID, entry.Path)
		}
	}
	if len(configuration.Models) != 2 || configuration.Models[0].DefaultVoicePreset == nil {
		t.Fatalf("the models are %+v", configuration.Models)
	}
}

func TestAMacRunsTheSpeechServerOnMetal(t *testing.T) {
	configuration, _ := speechServerConfigurationFor(map[string]string{}, blueclaw.SpeechListenAddress, "darwin", 8)
	if configuration.Backend != "metal" {
		t.Fatalf("a Mac runs the speech server on %s", configuration.Backend)
	}
}

func TestTheSpeechModelsAreMissingUntilTheirBlobsArePresent(t *testing.T) {
	storePath := t.TempDir()
	speechAssets := blueclaw.HostAssetsFor(blueclaw.HostAssetPurposeSpeech)
	first := speechAssets[0]
	path := hostassets.BlobPath(storePath, first)
	if errorValue := os.MkdirAll(filepath.Dir(path), 0o755); errorValue != nil {
		t.Fatal(errorValue)
	}
	if errorValue := os.WriteFile(path, make([]byte, first.SizeBytes), 0o644); errorValue != nil {
		t.Fatal(errorValue)
	}

	modelPaths, missing := presentSpeechModels(storePath)

	if modelPaths[first.Name] != path || len(missing) != len(speechAssets)-1 {
		t.Fatalf("with only %s present the models are %v and missing %v", first.Name, modelPaths, missing)
	}
}
