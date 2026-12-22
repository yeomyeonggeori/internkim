package capabilityd

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"strings"
	"unicode"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
	"github.com/yeomyeonggeori/internkim/internal/hostassets"
	"github.com/yeomyeonggeori/internkim/internal/runtime/blueclaw"
)

const (
	speechSynthesisPath         = "/v1/audio/speech"
	speechTranscriptionPath     = "/v1/audio/transcriptions/details"
	relayFileReadPath           = "/files/read"
	largestRecordingBytes       = 25 << 20
	largestSpokenAudioBytes     = 24 << 20
	speechNotReadyErrorCode     = "speech_not_ready"
	speechFailedErrorCode       = "speech_failed"
	speechInvalidInputErrorCode = "invalid_input"
	spokenAudioContentType      = "audio/wav"
	koreanLanguage              = "ko"
	englishLanguage             = "en"
)

type speechTranscribeInput struct {
	Attachments []string `json:"attachments"`
	Language    string   `json:"language"`
}

type speechSynthesizeInput struct {
	Text     string `json:"text"`
	Voice    string `json:"voice"`
	Language string `json:"language"`
}

type spokenAudio struct {
	Filename      string `json:"filename"`
	ContentType   string `json:"contentType"`
	SizeBytes     int    `json:"sizeBytes"`
	ContentBase64 string `json:"contentBase64"`
}

type speechSynthesizeResult struct {
	Voice       string        `json:"voice"`
	Language    string        `json:"language"`
	Attachments []spokenAudio `json:"attachments"`
}

type speechStatusResult struct {
	State     string   `json:"state"`
	Fraction  float64  `json:"fraction"`
	Failure   string   `json:"failure,omitempty"`
	Languages []string `json:"languages,omitempty"`
}

func (service Service) invokeSpeechStatusTool(_ context.Context, request capabilities.ToolInvokeRequest) (capabilities.ToolInvokeResponse, error) {
	result, errorValue := json.Marshal(service.speechStatus())
	if errorValue != nil {
		return capabilities.ToolInvokeResponse{}, errorValue
	}
	return capabilitySuccessResponse(request.ToolName, "ok", result)
}

func (service Service) speechStatus() speechStatusResult {
	status, errorValue := hostassets.ReadStatus(service.Configuration.WithDefaults().HostAssetStorePath)
	if errorValue != nil {
		return speechStatusResult{State: "failed", Failure: errorValue.Error()}
	}
	fraction, isReady, failure := status.PurposeFraction(blueclaw.HostAssetPurposeSpeech)
	switch {
	case failure != "":
		return speechStatusResult{State: "failed", Fraction: fraction, Failure: failure}
	case isReady:
		return speechStatusResult{State: "ready", Fraction: 1, Languages: []string{koreanLanguage, englishLanguage}}
	default:
		return speechStatusResult{State: "preparing", Fraction: fraction}
	}
}

func (service Service) invokeSpeechTranscribeTool(ctx context.Context, request capabilities.ToolInvokeRequest) (capabilities.ToolInvokeResponse, error) {
	if refusal, isRefused := service.refusalWhileSpeechIsNotReady(request.ToolName); isRefused {
		return refusal, nil
	}
	var input speechTranscribeInput
	if errorValue := json.Unmarshal(request.Input, &input); errorValue != nil || len(input.Attachments) != 1 {
		return speechFailure(request.ToolName, "name exactly one recording in attachments", speechInvalidInputErrorCode, false), nil
	}
	recording, errorValue := service.readForTheRequester(ctx, request.Context.RequesterEmail, input.Attachments[0], largestRecordingBytes)
	if errorValue != nil {
		return speechFailure(request.ToolName, errorValue.Error(), failureCodeOf(errorValue), false), nil
	}
	text, errorValue := service.transcribe(ctx, recording, input.Language)
	if errorValue != nil {
		return speechFailure(request.ToolName, errorValue.Error(), speechFailedErrorCode, true), nil
	}
	result, errorValue := json.Marshal(map[string]string{"text": text})
	if errorValue != nil {
		return capabilities.ToolInvokeResponse{}, errorValue
	}
	return capabilitySuccessResponse(request.ToolName, "ok", result)
}

func (service Service) invokeSpeechSynthesizeTool(ctx context.Context, request capabilities.ToolInvokeRequest) (capabilities.ToolInvokeResponse, error) {
	if refusal, isRefused := service.refusalWhileSpeechIsNotReady(request.ToolName); isRefused {
		return refusal, nil
	}
	var input speechSynthesizeInput
	if errorValue := json.Unmarshal(request.Input, &input); errorValue != nil || strings.TrimSpace(input.Text) == "" {
		return speechFailure(request.ToolName, "text to read aloud is required", speechInvalidInputErrorCode, false), nil
	}
	language := languageToRead(input.Text, input.Language)
	audio, errorValue := service.synthesize(ctx, input.Text, input.Voice, language)
	if errorValue != nil {
		return speechFailure(request.ToolName, errorValue.Error(), speechFailedErrorCode, true), nil
	}
	result, errorValue := json.Marshal(speechSynthesizeResult{
		Voice:    input.Voice,
		Language: language,
		Attachments: []spokenAudio{{
			Filename:      "answer.wav",
			ContentType:   spokenAudioContentType,
			SizeBytes:     len(audio),
			ContentBase64: base64.StdEncoding.EncodeToString(audio),
		}},
	})
	if errorValue != nil {
		return capabilities.ToolInvokeResponse{}, errorValue
	}
	return capabilitySuccessResponse(request.ToolName, "ok", result)
}

func (service Service) refusalWhileSpeechIsNotReady(toolName string) (capabilities.ToolInvokeResponse, bool) {
	status := service.speechStatus()
	if status.State == "ready" {
		return capabilities.ToolInvokeResponse{}, false
	}
	reason := fmt.Sprintf("the company's computer is still fetching its speech models (%.0f%%)", status.Fraction*100)
	if status.State == "failed" {
		reason = "the company's computer could not fetch its speech models: " + status.Failure
	}
	return speechFailure(toolName, reason, speechNotReadyErrorCode, status.State != "failed"), true
}

func languageToRead(text string, asked string) string {
	if asked == koreanLanguage || asked == englishLanguage {
		return asked
	}
	for _, character := range text {
		if unicode.Is(unicode.Hangul, character) {
			return koreanLanguage
		}
	}
	return englishLanguage
}

func (service Service) transcribe(ctx context.Context, recording []byte, language string) (string, error) {
	var body bytes.Buffer
	form := multipart.NewWriter(&body)
	if errorValue := form.WriteField("model", blueclaw.SpeechRecognitionModelID); errorValue != nil {
		return "", errorValue
	}
	if language != "" {
		if errorValue := form.WriteField("language", language); errorValue != nil {
			return "", errorValue
		}
	}
	part, errorValue := form.CreateFormFile("file", "recording.wav")
	if errorValue != nil {
		return "", errorValue
	}
	if _, errorValue := part.Write(recording); errorValue != nil {
		return "", errorValue
	}
	if errorValue := form.Close(); errorValue != nil {
		return "", errorValue
	}
	var answer struct {
		Text string `json:"text"`
	}
	answered, errorValue := service.askTheSpeechServer(ctx, speechTranscriptionPath, form.FormDataContentType(), &body, relayFileAnswerLimit)
	if errorValue != nil {
		return "", errorValue
	}
	if errorValue := json.Unmarshal(answered, &answer); errorValue != nil {
		return "", fmt.Errorf("the speech server answered a transcription that is not JSON: %w", errorValue)
	}
	return strings.TrimSpace(answer.Text), nil
}

func (service Service) synthesize(ctx context.Context, text string, voice string, language string) ([]byte, error) {
	document, errorValue := json.Marshal(map[string]string{
		"model":    blueclaw.SpeechSynthesisModelID,
		"input":    text,
		"voice":    voice,
		"language": language,
	})
	if errorValue != nil {
		return nil, errorValue
	}
	return service.askTheSpeechServer(ctx, speechSynthesisPath, "application/json", bytes.NewReader(document), largestSpokenAudioBytes)
}

func (service Service) askTheSpeechServer(ctx context.Context, path string, contentType string, body io.Reader, largestAnswerBytes int64) ([]byte, error) {
	address := strings.TrimRight(service.Configuration.WithDefaults().SpeechServerURL, "/") + path
	request, errorValue := http.NewRequestWithContext(ctx, http.MethodPost, address, body)
	if errorValue != nil {
		return nil, errorValue
	}
	request.Header.Set("Content-Type", contentType)
	response, errorValue := service.httpClient().Do(request)
	if errorValue != nil {
		return nil, fmt.Errorf("the speech server could not be reached: %w", errorValue)
	}
	defer response.Body.Close()
	answered, errorValue := io.ReadAll(io.LimitReader(response.Body, largestAnswerBytes+1))
	if errorValue != nil {
		return nil, errorValue
	}
	if int64(len(answered)) > largestAnswerBytes {
		return nil, fmt.Errorf("the speech server answered more than %d bytes", largestAnswerBytes)
	}
	if response.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("the speech server answered %s: %s", response.Status, strings.TrimSpace(string(answered)))
	}
	return answered, nil
}

func (service Service) readForTheRequester(ctx context.Context, requesterEmail string, path string, largestBytes int64) ([]byte, error) {
	if strings.TrimSpace(requesterEmail) == "" {
		return nil, errors.New(path + " is read as the person who asked, and this request names nobody")
	}
	document, errorValue := json.Marshal(map[string]any{"requester": requesterEmail, "path": path, "largestBytes": largestBytes})
	if errorValue != nil {
		return nil, errorValue
	}
	address := strings.TrimRight(service.Configuration.WithDefaults().RelayBaseURL, "/") + relayFileReadPath
	request, errorValue := http.NewRequestWithContext(ctx, http.MethodPost, address, bytes.NewReader(document))
	if errorValue != nil {
		return nil, errorValue
	}
	request.Header.Set("Content-Type", "application/json")
	response, errorValue := service.httpClient().Do(request)
	if errorValue != nil {
		return nil, fmt.Errorf("%s: the company computer could not be asked for it: %w", path, errorValue)
	}
	defer response.Body.Close()
	content, errorValue := io.ReadAll(io.LimitReader(response.Body, largestBytes+1))
	if errorValue != nil {
		return nil, errorValue
	}
	if response.StatusCode != http.StatusOK {
		return nil, relayRefusalOf(path, content, response.Status)
	}
	if int64(len(content)) > largestBytes {
		return nil, fmt.Errorf("%s is more than the %d bytes a recording may be", path, largestBytes)
	}
	return content, nil
}

func speechFailure(toolName string, message string, code string, retryable bool) capabilities.ToolInvokeResponse {
	const stage = "speech"
	result, _ := json.Marshal(map[string]any{
		"status":       "error",
		"message":      message,
		"errorCode":    code,
		"failureStage": stage,
		"retryable":    retryable,
		"safeRetry":    retryable,
	})
	return capabilities.ToolInvokeResponse{
		Provider:        blueclaw.HostAssetPurposeSpeech,
		SelectedBackend: capabilities.LLMBackendDevice,
		ToolName:        toolName,
		Outcome:         capabilities.ToolOutcomeFailed,
		Effects:         []capabilities.ResourceEffect{},
		Status:          "error",
		IsError:         true,
		Message:         message,
		ErrorCode:       code,
		FailureStage:    stage,
		Retryable:       retryable,
		SafeRetry:       retryable,
		Result:          result,
	}
}
