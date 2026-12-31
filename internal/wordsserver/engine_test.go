package wordsserver

import (
	"errors"
	"os"
	"path/filepath"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/litertlm"
)

func openerOf(engines map[litertlm.Accelerator]*scriptedEngine) Opener {
	return func(_ string, accelerator litertlm.Accelerator) (Engine, error) {
		engine, isThere := engines[accelerator]
		if !isThere {
			return nil, errors.New("this computer has none")
		}
		return engine, nil
	}
}

func ignoreReport(string, ...any) {}

func TestTheGPUAnswersWhenItCanAndTheCPUOtherwise(t *testing.T) {
	broken := func(Request) (Completion, error) { return Completion{}, errors.New("device lost") }
	for name, scene := range map[string]struct {
		engines map[litertlm.Accelerator]*scriptedEngine
		kept    litertlm.Accelerator
	}{
		"a working GPU": {map[litertlm.Accelerator]*scriptedEngine{litertlm.GPU: {complete: echo}, litertlm.CPU: {complete: echo}}, litertlm.GPU},
		"a broken GPU":  {map[litertlm.Accelerator]*scriptedEngine{litertlm.GPU: {complete: broken}, litertlm.CPU: {complete: echo}}, litertlm.CPU},
		"no GPU":        {map[litertlm.Accelerator]*scriptedEngine{litertlm.CPU: {complete: echo}}, litertlm.CPU},
	} {
		kept, errorValue := OpenUsable(openerOf(scene.engines), "", ignoreReport)
		if errorValue != nil || kept != Engine(scene.engines[scene.kept]) {
			t.Errorf("%s: kept %v: %v", name, kept, errorValue)
		}
		if gpu := scene.engines[litertlm.GPU]; gpu != nil && (gpu.closed.Load() == 1) != (scene.kept == litertlm.CPU) {
			t.Errorf("%s: the GPU's engine was closed %d times", name, gpu.closed.Load())
		}
	}
}

func TestRoomIsReadFromWhatTheComputerSaysIsAvailable(t *testing.T) {
	for information, hasRoom := range map[string]bool{
		"MemTotal: 7801856 kB\nMemFree: 100000 kB\nMemAvailable: 4557824 kB\n": true,
		"MemTotal: 7801856 kB\nMemFree: 900000 kB\nMemAvailable: 1048576 kB\n": false,
		"MemTotal: 7801856 kB\n": true,
	} {
		path := filepath.Join(t.TempDir(), "meminfo")
		if errorValue := os.WriteFile(path, []byte(information), 0o644); errorValue != nil {
			t.Fatal(errorValue)
		}
		if errorValue := HasRoomAccordingTo(path)(); (errorValue == nil) != hasRoom {
			t.Errorf("%q: %v", information, errorValue)
		}
	}
	if errorValue := HasRoomAccordingTo(filepath.Join(t.TempDir(), "missing"))(); errorValue != nil {
		t.Errorf("a computer that does not say was refused: %v", errorValue)
	}
}
