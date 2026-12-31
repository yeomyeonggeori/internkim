package litertlm

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"strings"

	"github.com/ebitengine/purego"
)

// The values LiteRT-LM's C API 1.2.0 gives these names, in c/engine.h and
// c/error_reporter.h.
const (
	statusOK              = 0
	statusInvalidArgument = 3
	logErrorsOnly         = 4
)

var ErrInputRefused = errors.New("LiteRT-LM refuses this input")

type Accelerator string

const (
	GPU Accelerator = "gpu"
	CPU Accelerator = "cpu"
)

type Library struct {
	setLogLevel      func(level int32) int32
	lastErrorMessage func() string
}

func Load(path string, functionsByName map[string]any) (*Library, error) {
	handle, errorValue := purego.Dlopen(path, purego.RTLD_NOW|purego.RTLD_LOCAL)
	if errorValue != nil {
		return nil, fmt.Errorf("load LiteRT-LM from %s: %w", path, errorValue)
	}
	library := &Library{}
	for _, functions := range []map[string]any{library.functionsByName(), functionsByName} {
		if errorValue := register(path, handle, functions); errorValue != nil {
			return nil, errorValue
		}
	}
	library.setLogLevel(logErrorsOnly)
	return library, nil
}

func (library *Library) functionsByName() map[string]any {
	return map[string]any{
		"litert_lm_set_min_log_level":      &library.setLogLevel,
		"litert_lm_get_last_error_message": &library.lastErrorMessage,
	}
}

func register(path string, handle uintptr, functionsByName map[string]any) error {
	for name, function := range functionsByName {
		address, errorValue := purego.Dlsym(handle, name)
		if errorValue != nil {
			return fmt.Errorf("%s has no %s: %w", path, name, errorValue)
		}
		purego.RegisterFunc(function, address)
	}
	return nil
}

func (library *Library) KeepErrorsOnThisThread() func() {
	runtime.LockOSThread()
	return runtime.UnlockOSThread
}

func (library *Library) Check(status int32) error {
	if status == statusOK {
		return nil
	}
	message := strings.Join(strings.Fields(library.lastErrorMessage()), " ")
	if status == statusInvalidArgument {
		return fmt.Errorf("%w: %s", ErrInputRefused, message)
	}
	return fmt.Errorf("LiteRT-LM answered status %d: %s", status, message)
}

// LiteRT-LM names a cached file after the model file's size and modification
// time (runtime/util/file_util.cc), so a package that lands the same model again
// would leave the earlier copy behind.
func EmptyDirectory(path string) error {
	entries, errorValue := os.ReadDir(path)
	if errorValue != nil {
		return errorValue
	}
	for _, entry := range entries {
		if errorValue := os.RemoveAll(filepath.Join(path, entry.Name())); errorValue != nil {
			return errorValue
		}
	}
	return nil
}
