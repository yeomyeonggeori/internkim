package embeddingserver

import (
	"errors"
	"fmt"
	"unsafe"

	"github.com/yeomyeonggeori/internkim/internal/litertlm"
)

// The values LiteRT-LM's C API 1.2.0 gives these names, in c/engine.h and
// c/embedding_engine.h.
const (
	inputIsText        = 0
	overflowIsAveraged = 0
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
	if errorValue := litertlm.EmptyDirectory(configuration.CachePath); errorValue != nil {
		return nil, errorValue
	}
	return func(accelerator litertlm.Accelerator) (Engine, error) {
		return library.open(configuration, accelerator)
	}, nil
}

type liteRT struct {
	*litertlm.Library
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
	library := &liteRT{}
	loaded, errorValue := litertlm.Load(path, library.functionsByName())
	if errorValue != nil {
		return nil, errorValue
	}
	library.Library = loaded
	return library, nil
}

func (library *liteRT) open(configuration LiteRTConfiguration, accelerator litertlm.Accelerator) (Engine, error) {
	defer library.KeepErrorsOnThisThread()()
	var settings uintptr
	if errorValue := library.Check(library.createSettings(configuration.ModelPath, string(accelerator), 0, 0, &settings)); errorValue != nil {
		return nil, fmt.Errorf("open %s: %w", configuration.ModelPath, errorValue)
	}
	defer library.deleteSettings(settings)
	if errorValue := errors.Join(
		library.Check(library.setThreads(settings, int32(max(1, configuration.ProcessorCores/2)))),
		library.Check(library.setCachePath(settings, configuration.CachePath)),
		library.Check(library.setLongestInput(settings, longestInputTokens)),
	); errorValue != nil {
		return nil, errorValue
	}
	opened := &liteRTEngine{library: library}
	if errorValue := library.Check(library.createEngine(settings, &opened.engine)); errorValue != nil {
		return nil, errorValue
	}
	if errorValue := library.Check(library.createOptions(&opened.options)); errorValue != nil {
		opened.Close()
		return nil, errorValue
	}
	if errorValue := library.Check(library.setOverflow(opened.options, overflowIsAveraged)); errorValue != nil {
		opened.Close()
		return nil, errorValue
	}
	return opened, nil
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
	defer library.KeepErrorsOnThisThread()()
	var input uintptr
	if errorValue := library.Check(library.createInput(inputIsText, text, uintptr(len(text)), &input)); errorValue != nil {
		return nil, errorValue
	}
	defer library.deleteInput(input)
	var response uintptr
	if errorValue := library.Check(library.computeEmbedding(opened.engine, &input, 1, opened.options, &response)); errorValue != nil {
		return nil, errorValue
	}
	defer library.deleteResponse(response)
	return library.valuesOf(response)
}

func (library *liteRT) valuesOf(response uintptr) ([]float32, error) {
	var size uintptr
	if errorValue := library.Check(library.getEmbeddingSize(response, &size)); errorValue != nil {
		return nil, errorValue
	}
	var values unsafe.Pointer
	if errorValue := library.Check(library.getEmbeddingValue(response, &values)); errorValue != nil {
		return nil, errorValue
	}
	if size == 0 || values == nil {
		return nil, errors.New("LiteRT-LM answered an embedding with no values")
	}
	return append([]float32(nil), unsafe.Slice((*float32)(values), size)...), nil
}
