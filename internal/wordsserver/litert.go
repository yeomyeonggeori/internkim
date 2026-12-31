package wordsserver

import (
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"unsafe"

	"github.com/yeomyeonggeori/internkim/internal/litertlm"
)

// The values LiteRT-LM's C API 1.2.0 gives these names, in c/engine.h and
// c/conversation.h.
const (
	samplerIsGreedy        = 3
	alwaysSpeculate        = 1
	constraintIsJSONSchema = 2
	constrainedByGuidance  = 1
)

const longestConversationTokens = 8192

type LiteRTConfiguration struct {
	LibraryPath    string
	CachePath      string
	Version        string
	ProcessorCores int
}

func LiteRTOpener(configuration LiteRTConfiguration) (Opener, error) {
	library := &liteRT{}
	loaded, errorValue := litertlm.Load(configuration.LibraryPath, library.functionsByName())
	if errorValue != nil {
		return nil, errorValue
	}
	library.Library = loaded
	return func(modelPath string, accelerator litertlm.Accelerator) (Engine, error) {
		compiledPath, errorValue := CompiledFor(configuration.CachePath, configuration.Version, modelPath)
		if errorValue != nil {
			return nil, errorValue
		}
		return library.open(modelPath, compiledPath, configuration.ProcessorCores, accelerator)
	}, nil
}

type liteRT struct {
	*litertlm.Library
	createSettings     func(modelPath string, backend string, visionBackend uintptr, audioBackend uintptr, settings *uintptr) int32
	deleteSettings     func(settings uintptr)
	setLongest         func(settings uintptr, tokens int32) int32
	setThreads         func(settings uintptr, threads int32) int32
	setCachePath       func(settings uintptr, path string) int32
	createSpeculation  func(speculation *uintptr) int32
	deleteSpeculation  func(speculation uintptr)
	setSpeculationMode func(speculation uintptr, mode int32) int32
	setSpeculation     func(settings uintptr, speculation uintptr) int32
	countTokens        func(settings uintptr) int32
	createEngine       func(settings uintptr, engine *uintptr) int32
	deleteEngine       func(engine uintptr)

	createSampler        func(kind int32, sampler *uintptr) int32
	deleteSampler        func(sampler uintptr)
	createSession        func(session *uintptr) int32
	deleteSession        func(session uintptr)
	setLongestOutput     func(session uintptr, tokens int32) int32
	setSampler           func(session uintptr, sampler uintptr) int32
	createSetup          func(setup *uintptr) int32
	deleteSetup          func(setup uintptr)
	setSession           func(setup uintptr, session uintptr) int32
	setSystemMessage     func(setup uintptr, document string) int32
	setEarlierMessages   func(setup uintptr, document string) int32
	allowConstraint      func(setup uintptr, isAllowed bool) int32
	setConstraintBackend func(setup uintptr, provider int32) int32
	createConversation   func(engine uintptr, setup uintptr, conversation *uintptr) int32
	deleteConversation   func(conversation uintptr)

	createOptions func(options *uintptr) int32
	deleteOptions func(options uintptr)
	setConstraint func(options uintptr, kind int32, constraint string) int32
	send          func(conversation uintptr, message string, extraContext uintptr, options uintptr, response *uintptr) int32
	readResponse  func(response uintptr, document *unsafe.Pointer) int32
	deleteReply   func(response uintptr)

	createCounts   func(conversation uintptr, counts *uintptr) int32
	deleteCounts   func(counts uintptr)
	countTurns     func(counts uintptr, turns *uintptr) int32
	tokensInOutput func(counts uintptr, turn uintptr, tokens *uintptr) int32
}

func (library *liteRT) functionsByName() map[string]any {
	return map[string]any{
		"litert_lm_engine_settings_create":                              &library.createSettings,
		"litert_lm_engine_settings_delete":                              &library.deleteSettings,
		"litert_lm_engine_settings_set_max_num_tokens":                  &library.setLongest,
		"litert_lm_engine_settings_set_num_threads":                     &library.setThreads,
		"litert_lm_engine_settings_set_cache_dir":                       &library.setCachePath,
		"litert_lm_speculative_decoding_config_create":                  &library.createSpeculation,
		"litert_lm_speculative_decoding_config_delete":                  &library.deleteSpeculation,
		"litert_lm_speculative_decoding_config_set_mode":                &library.setSpeculationMode,
		"litert_lm_engine_settings_set_speculative_decoding_config":     &library.setSpeculation,
		"litert_lm_engine_settings_enable_benchmark":                    &library.countTokens,
		"litert_lm_engine_create":                                       &library.createEngine,
		"litert_lm_engine_delete":                                       &library.deleteEngine,
		"litert_lm_sampler_params_create":                               &library.createSampler,
		"litert_lm_sampler_params_delete":                               &library.deleteSampler,
		"litert_lm_session_config_create":                               &library.createSession,
		"litert_lm_session_config_delete":                               &library.deleteSession,
		"litert_lm_session_config_set_max_output_tokens":                &library.setLongestOutput,
		"litert_lm_session_config_set_sampler_params":                   &library.setSampler,
		"litert_lm_conversation_config_create":                          &library.createSetup,
		"litert_lm_conversation_config_delete":                          &library.deleteSetup,
		"litert_lm_conversation_config_set_session_config":              &library.setSession,
		"litert_lm_conversation_config_set_system_message":              &library.setSystemMessage,
		"litert_lm_conversation_config_set_messages":                    &library.setEarlierMessages,
		"litert_lm_conversation_config_set_enable_constrained_decoding": &library.allowConstraint,
		"litert_lm_conversation_config_set_constraint_provider":         &library.setConstraintBackend,
		"litert_lm_conversation_create":                                 &library.createConversation,
		"litert_lm_conversation_delete":                                 &library.deleteConversation,
		"litert_lm_conversation_optional_args_create":                   &library.createOptions,
		"litert_lm_conversation_optional_args_delete":                   &library.deleteOptions,
		"litert_lm_conversation_optional_args_set_constraint":           &library.setConstraint,
		"litert_lm_conversation_send_message":                           &library.send,
		"litert_lm_json_response_get_string":                            &library.readResponse,
		"litert_lm_json_response_delete":                                &library.deleteReply,
		"litert_lm_conversation_get_benchmark_info":                     &library.createCounts,
		"litert_lm_benchmark_info_delete":                               &library.deleteCounts,
		"litert_lm_benchmark_info_get_num_decode_turns":                 &library.countTurns,
		"litert_lm_benchmark_info_get_decode_token_count_at":            &library.tokensInOutput,
	}
}

func (library *liteRT) open(modelPath string, compiledPath string, processorCores int, accelerator litertlm.Accelerator) (Engine, error) {
	defer library.KeepErrorsOnThisThread()()
	var settings uintptr
	if errorValue := library.Check(library.createSettings(modelPath, string(accelerator), 0, 0, &settings)); errorValue != nil {
		return nil, fmt.Errorf("open %s: %w", modelPath, errorValue)
	}
	defer library.deleteSettings(settings)
	if errorValue := errors.Join(
		library.Check(library.setLongest(settings, longestConversationTokens)),
		library.Check(library.setThreads(settings, int32(max(1, processorCores/2)))),
		library.Check(library.setCachePath(settings, compiledPath)),
		library.Check(library.countTokens(settings)),
		library.speculate(settings),
	); errorValue != nil {
		return nil, errorValue
	}
	opened := &liteRTEngine{library: library}
	if errorValue := library.Check(library.createEngine(settings, &opened.engine)); errorValue != nil {
		return nil, errorValue
	}
	return opened, nil
}

func (library *liteRT) speculate(settings uintptr) error {
	var speculation uintptr
	if errorValue := library.Check(library.createSpeculation(&speculation)); errorValue != nil {
		return errorValue
	}
	defer library.deleteSpeculation(speculation)
	return errors.Join(
		library.Check(library.setSpeculationMode(speculation, alwaysSpeculate)),
		library.Check(library.setSpeculation(settings, speculation)),
	)
}

type liteRTEngine struct {
	library *liteRT
	engine  uintptr
}

func (opened *liteRTEngine) Close() {
	opened.library.deleteEngine(opened.engine)
}

func (opened *liteRTEngine) Complete(request Request) (Completion, error) {
	library := opened.library
	defer library.KeepErrorsOnThisThread()()
	conversation, errorValue := opened.startConversation(request)
	if errorValue != nil {
		return Completion{}, errorValue
	}
	defer library.deleteConversation(conversation)
	var options uintptr
	if errorValue := library.Check(library.createOptions(&options)); errorValue != nil {
		return Completion{}, errorValue
	}
	defer library.deleteOptions(options)
	if request.Schema != "" {
		if errorValue := library.Check(library.setConstraint(options, constraintIsJSONSchema, request.Schema)); errorValue != nil {
			return Completion{}, errorValue
		}
	}
	var response uintptr
	if errorValue := library.Check(library.send(conversation, documentOf(messageOf(request.Messages[len(request.Messages)-1])), 0, options, &response)); errorValue != nil {
		return Completion{}, errorValue
	}
	defer library.deleteReply(response)
	text, errorValue := library.textIn(response)
	if errorValue != nil {
		return Completion{}, errorValue
	}
	outputTokens, errorValue := library.lastOutputTokens(conversation)
	return Completion{Text: text, FinishReason: finishReason(outputTokens, request.LongestTokens)}, errorValue
}

// LiteRT-LM 0.21.0 gives "stop" as the finish_reason of an answer that ran into
// max_output_tokens, so the tokens it counted say which it was.
func finishReason(outputTokens int, longestTokens int) string {
	if outputTokens >= longestTokens {
		return finishedAtLongest
	}
	return finishedByItself
}

func (library *liteRT) lastOutputTokens(conversation uintptr) (int, error) {
	var counts, turns, tokens uintptr
	if errorValue := library.Check(library.createCounts(conversation, &counts)); errorValue != nil {
		return 0, errorValue
	}
	defer library.deleteCounts(counts)
	if errorValue := library.Check(library.countTurns(counts, &turns)); errorValue != nil || turns == 0 {
		return 0, errorValue
	}
	errorValue := library.Check(library.tokensInOutput(counts, turns-1, &tokens))
	return int(tokens), errorValue
}

func (opened *liteRTEngine) startConversation(request Request) (uintptr, error) {
	library := opened.library
	var setup uintptr
	if errorValue := library.Check(library.createSetup(&setup)); errorValue != nil {
		return 0, errorValue
	}
	defer library.deleteSetup(setup)
	if errorValue := errors.Join(
		library.limitAnswer(setup, request.LongestTokens),
		library.tellWhatCameBefore(setup, request.Messages[:len(request.Messages)-1]),
	); errorValue != nil {
		return 0, errorValue
	}
	if request.Schema != "" {
		if errorValue := errors.Join(
			library.Check(library.allowConstraint(setup, true)),
			library.Check(library.setConstraintBackend(setup, constrainedByGuidance)),
		); errorValue != nil {
			return 0, errorValue
		}
	}
	var conversation uintptr
	errorValue := library.Check(library.createConversation(opened.engine, setup, &conversation))
	return conversation, errorValue
}

func (library *liteRT) limitAnswer(setup uintptr, longestTokens int) error {
	var session, sampler uintptr
	if errorValue := library.Check(library.createSession(&session)); errorValue != nil {
		return errorValue
	}
	defer library.deleteSession(session)
	if errorValue := library.Check(library.createSampler(samplerIsGreedy, &sampler)); errorValue != nil {
		return errorValue
	}
	defer library.deleteSampler(sampler)
	return errors.Join(
		library.Check(library.setLongestOutput(session, int32(longestTokens))),
		library.Check(library.setSampler(session, sampler)),
		library.Check(library.setSession(setup, session)),
	)
}

func (library *liteRT) tellWhatCameBefore(setup uintptr, messages []Message) error {
	instructions := []string{}
	earlier := []conversationMessage{}
	for _, message := range messages {
		if message.Role == "system" {
			instructions = append(instructions, message.Content)
			continue
		}
		earlier = append(earlier, messageOf(message))
	}
	if len(instructions) > 0 {
		if errorValue := library.Check(library.setSystemMessage(setup, documentOf(textOf(strings.Join(instructions, "\n\n"))))); errorValue != nil {
			return errorValue
		}
	}
	if len(earlier) == 0 {
		return nil
	}
	return library.Check(library.setEarlierMessages(setup, documentOf(earlier)))
}

type conversationMessage struct {
	Role    string             `json:"role"`
	Content []conversationText `json:"content"`
}

type conversationText struct {
	Type string `json:"type"`
	Text string `json:"text"`
}

func messageOf(message Message) conversationMessage {
	return conversationMessage{Role: message.Role, Content: textOf(message.Content)}
}

func textOf(text string) []conversationText {
	return []conversationText{{Type: "text", Text: text}}
}

func documentOf(value any) string {
	document, _ := json.Marshal(value)
	return string(document)
}

func (library *liteRT) textIn(response uintptr) (string, error) {
	var document unsafe.Pointer
	if errorValue := library.Check(library.readResponse(response, &document)); errorValue != nil {
		return "", errorValue
	}
	return readText(bytesOf(document))
}

func bytesOf(text unsafe.Pointer) []byte {
	if text == nil {
		return nil
	}
	length := 0
	for *(*byte)(unsafe.Add(text, length)) != 0 {
		length++
	}
	return append([]byte(nil), unsafe.Slice((*byte)(text), length)...)
}

func readText(document []byte) (string, error) {
	answered := struct {
		Content []conversationText `json:"content"`
	}{}
	if errorValue := json.Unmarshal(document, &answered); errorValue != nil {
		return "", fmt.Errorf("read what LiteRT-LM answered: %w", errorValue)
	}
	text := strings.Builder{}
	for _, part := range answered.Content {
		text.WriteString(part.Text)
	}
	return text.String(), nil
}
