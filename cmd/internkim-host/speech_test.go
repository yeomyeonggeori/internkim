package main

import (
	"context"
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

	configuration, errorValue := speechServerConfigurationFor(modelPaths, blueclaw.SpeechListenAddress, "cuda", 6)
	if errorValue != nil {
		t.Fatal(errorValue)
	}

	document, _ := json.Marshal(configuration)
	written := map[string]any{}
	_ = json.Unmarshal(document, &written)
	for key, expected := range map[string]any{
		"host": "127.0.0.1", "port": 18096.0, "backend": "cuda", "threads": 6.0,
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

func TestSpeechRunsOnTheGPUTheServerListsAndOnTheCPUWithoutOne(t *testing.T) {
	const processor = `{"backend":"cpu","type":"cpu"}`
	for name, server := range map[string]struct{ script, backend string }{
		"a Jetson":                {`echo '{"devices":[{"backend":"cuda","type":"gpu"},` + processor + `]}'`, "cuda"},
		"a Mac":                   {`echo '{"devices":[{"backend":"metal","type":"gpu"},{"backend":null,"type":"accel"},` + processor + `]}'`, "metal"},
		"no GPU":                  {`echo '{"devices":[` + processor + `]}'`, "cpu"},
		"a GPU without memory":    {"exit 134", "cpu"},
		"a listing nobody parses": {"echo available_devices=1", "cpu"},
	} {
		serverPath := filepath.Join(t.TempDir(), blueclaw.SpeechServerProgramName)
		if errorValue := os.WriteFile(serverPath, []byte("#!/bin/sh\n"+server.script+"\n"), 0o755); errorValue != nil {
			t.Fatal(errorValue)
		}
		if backend := speechBackendOf(context.Background(), serverPath); backend != server.backend {
			t.Errorf("%s runs speech on %s, not %s", name, backend, server.backend)
		}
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
