package embeddingserver

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"unsafe"

	"github.com/ebitengine/purego"
)

// The values LiteRT-LM's C API 1.2.0 gives these names, in c/engine.h,
// c/embedding_engine.h and c/error_reporter.h.
const (
	statusOK              = 0
	statusInvalidArgument = 3
	inputIsText           = 0
	overflowIsAveraged    = 0
	logErrorsOnly         = 4
)

const longestInputTokens = 2048

type LiteRTConfiguration struct {
	LibraryPath    string
	ModelPath      string
	CachePath      string
	ProcessorCores int
}

func LiteRTOpener(configuration LiteRTConfiguration) (Opener, error) {
	library, errorValue := loadLiteRT(configuration.LibraryPath)
	if errorValue != nil {
		return nil, errorValue
	}
	library.setLogLevel(logErrorsOnly)
	if errorValue := emptyDirectory(configuration.CachePath); errorValue != nil {
		return nil, errorValue
	}
	return func(accelerator Accelerator) (Engine, error) {
		return library.open(configuration, accelerator)
	}, nil
}

// LiteRT-LM names a cached file after the model file's size and modification
// time (runtime/util/file_util.cc), so a package that lands the same model again
// would leave the earlier copy behind.
func emptyDirectory(path string) error {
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

type liteRT struct {
	setLogLevel       func(level int32) int32
	lastErrorMessage  func() string
	createSettings    func(modelPath string, backend string, visionBackend uintptr, audioBackend uintptr, settings *uintptr) int32
	deleteSettings    func(settings uintptr)
	setThreads        func(settings uintptr, threads int32) int32
	setCachePath      func(settings uintptr, path string) int32
	setLongestInput   func(settings uintptr, tokens int32) int32
	createEngine      func(settings uintptr, engine *uintptr) int32
	deleteEngine      func(engine uintptr)
	createOptions     func(options *uintptr) int32
	deleteOptions     func(options uintptr)
	setOverflow       func(options uintptr, strategy int32) int32
	createInput       func(kind int32, data string, size uintptr, input *uintptr) int32
	deleteInput       func(input uintptr)
	computeEmbedding  func(engine uintptr, inputs *uintptr, inputCount uintptr, options uintptr, response *uintptr) int32
	deleteResponse    func(response uintptr)
	getEmbeddingSize  func(response uintptr, size *uintptr) int32
	getEmbeddingValue func(response uintptr, values *unsafe.Pointer) int32
}

func (library *liteRT) functionsByName() map[string]any {
	return map[string]any{
		"litert_lm_set_min_log_level":                              &library.setLogLevel,
		"litert_lm_get_last_error_message":                         &library.lastErrorMessage,
		"litert_lm_embedding_engine_settings_create":               &library.createSettings,
		"litert_lm_embedding_engine_settings_delete":               &library.deleteSettings,
		"litert_lm_embedding_engine_settings_set_num_threads":      &library.setThreads,
		"litert_lm_embedding_engine_settings_set_cache_dir":        &library.setCachePath,
		"litert_lm_embedding_engine_settings_set_max_input_length": &library.setLongestInput,
		"litert_lm_embedding_engine_create":                        &library.createEngine,
		"litert_lm_embedding_engine_delete":                        &library.deleteEngine,
		"litert_lm_embedding_options_create":                       &library.createOptions,
		"litert_lm_embedding_options_delete":                       &library.deleteOptions,
		"litert_lm_embedding_options_set_input_overflow_strategy":  &library.setOverflow,
		"litert_lm_input_data_create":                              &library.createInput,
		"litert_lm_input_data_delete":                              &library.deleteInput,
		"litert_lm_embedding_engine_compute_embedding":             &library.computeEmbedding,
		"litert_lm_embedding_response_delete":                      &library.deleteResponse,
		"litert_lm_embedding_response_get_size":                    &library.getEmbeddingSize,
		"litert_lm_embedding_response_get_values":                  &library.getEmbeddingValue,
	}
}

func loadLiteRT(path string) (*liteRT, error) {
	handle, errorValue := purego.Dlopen(path, purego.RTLD_NOW|purego.RTLD_LOCAL)
	if errorValue != nil {
		return nil, fmt.Errorf("load LiteRT-LM from %s: %w", path, errorValue)
	}
	library := &liteRT{}
	for name, function := range library.functionsByName() {
		address, errorValue := purego.Dlsym(handle, name)
		if errorValue != nil {
			return nil, fmt.Errorf("%s has no %s: %w", path, name, errorValue)
		}
		purego.RegisterFunc(function, address)
	}
	return library, nil
}

func (library *liteRT) open(configuration LiteRTConfiguration, accelerator Accelerator) (Engine, error) {
	defer library.keepErrorsOnThisThread()()
	var settings uintptr
	if errorValue := library.check(library.createSettings(configuration.ModelPath, string(accelerator), 0, 0, &settings)); errorValue != nil {
		return nil, fmt.Errorf("open %s: %w", configuration.ModelPath, errorValue)
	}
	defer library.deleteSettings(settings)
	if errorValue := errors.Join(
		library.check(library.setThreads(settings, int32(max(1, configuration.ProcessorCores/2)))),
		library.check(library.setCachePath(settings, configuration.CachePath)),
		library.check(library.setLongestInput(settings, longestInputTokens)),
	); errorValue != nil {
		return nil, errorValue
	}
	opened := &liteRTEngine{library: library}
	if errorValue := library.check(library.createEngine(settings, &opened.engine)); errorValue != nil {
		return nil, errorValue
	}
	if errorValue := library.check(library.createOptions(&opened.options)); errorValue != nil {
		opened.Close()
		return nil, errorValue
	}
	if errorValue := library.check(library.setOverflow(opened.options, overflowIsAveraged)); errorValue != nil {
		opened.Close()
		return nil, errorValue
	}
	return opened, nil
}

func (library *liteRT) keepErrorsOnThisThread() func() {
	runtime.LockOSThread()
	return runtime.UnlockOSThread
}

func (library *liteRT) check(status int32) error {
	if status == statusOK {
		return nil
	}
	message := strings.Join(strings.Fields(library.lastErrorMessage()), " ")
	if status == statusInvalidArgument {
		return fmt.Errorf("%w: %s", ErrInputRefused, message)
	}
	return fmt.Errorf("LiteRT-LM answered status %d: %s", status, message)
}

type liteRTEngine struct {
	library *liteRT
	engine  uintptr
	options uintptr
}

func (opened *liteRTEngine) Close() {
	if opened.options != 0 {
		opened.library.deleteOptions(opened.options)
	}
	opened.library.deleteEngine(opened.engine)
}

func (opened *liteRTEngine) Embed(text string) ([]float32, error) {
	library := opened.library
	defer library.keepErrorsOnThisThread()()
	var input uintptr
	if errorValue := library.check(library.createInput(inputIsText, text, uintptr(len(text)), &input)); errorValue != nil {
		return nil, errorValue
	}
	defer library.deleteInput(input)
	var response uintptr
	if errorValue := library.check(library.computeEmbedding(opened.engine, &input, 1, opened.options, &response)); errorValue != nil {
		return nil, errorValue
	}
	defer library.deleteResponse(response)
	return library.valuesOf(response)
}

func (library *liteRT) valuesOf(response uintptr) ([]float32, error) {
	var size uintptr
	if errorValue := library.check(library.getEmbeddingSize(response, &size)); errorValue != nil {
		return nil, errorValue
	}
	var values unsafe.Pointer
	if errorValue := library.check(library.getEmbeddingValue(response, &values)); errorValue != nil {
		return nil, errorValue
	}
	if size == 0 || values == nil {
		return nil, errors.New("LiteRT-LM answered an embedding with no values")
	}
	return append([]float32(nil), unsafe.Slice((*float32)(values), size)...), nil
}
