package capabilityd

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
	"github.com/yeomyeonggeori/internkim/internal/hostassets"
	"github.com/yeomyeonggeori/internkim/internal/runtime/blueclaw"
)

const sampleRecording = "RIFF-sample-recording"

func aStoreHoldingTheSpeechModels(t *testing.T, held func(asset blueclaw.HostAsset) hostassets.AssetStatus) string {
	t.Helper()
	store := t.TempDir()
	status := hostassets.Status{}
	for _, asset := range blueclaw.HostAssetsFor(blueclaw.HostAssetPurposeSpeech) {
		status.Assets = append(status.Assets, held(asset))
	}
	document, errorValue := json.Marshal(status)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	if errorValue := os.WriteFile(filepath.Join(store, "status.json"), document, 0o644); errorValue != nil {
		t.Fatal(errorValue)
	}
	return store
}

func everyModelPresent(asset blueclaw.HostAsset) hostassets.AssetStatus {
	return hostassets.AssetStatus{Name: asset.Name, Purpose: asset.Purpose, SizeBytes: asset.SizeBytes, PresentBytes: asset.SizeBytes, State: hostassets.StatePresent}
}

func halfOfEachModel(asset blueclaw.HostAsset) hostassets.AssetStatus {
	return hostassets.AssetStatus{Name: asset.Name, Purpose: asset.Purpose, SizeBytes: asset.SizeBytes, PresentBytes: asset.SizeBytes / 2, State: hostassets.StateFetching}
}

type speechHeard struct {
	model    string
	language string
	voice    string
	input    string
	file     string
}

func aSpeechServer(t *testing.T, heard *speechHeard) string {
	t.Helper()
	server := httptest.NewServer(http.HandlerFunc(func(responseWriter http.ResponseWriter, request *http.Request) {
		switch request.URL.Path {
		case speechTranscriptionPath:
			upload, _, errorValue := request.FormFile("file")
			if errorValue != nil {
				t.Fatal(errorValue)
			}
			content, _ := io.ReadAll(upload)
			heard.model, heard.language, heard.file = request.FormValue("model"), request.FormValue("language"), string(content)
			_ = json.NewEncoder(responseWriter).Encode(map[string]any{"text": " 내일 일정 알려줘 ", "timing": map[string]float64{"wall_ms": 1}})
		case speechSynthesisPath:
			var asked map[string]string
			if errorValue := json.NewDecoder(request.Body).Decode(&asked); errorValue != nil {
				t.Fatal(errorValue)
			}
			heard.model, heard.language, heard.voice, heard.input = asked["model"], asked["language"], asked["voice"], asked["input"]
			responseWriter.Header().Set("Content-Type", "audio/wav")
			_, _ = responseWriter.Write([]byte("RIFF-spoken-answer"))
		default:
			t.Fatalf("the speech server was asked at %s", request.URL.Path)
		}
	}))
	t.Cleanup(server.Close)
	return server.URL
}

func aRelayHandingOverARecording(t *testing.T, asked *[]fileAskedOfTheRelay) string {
	t.Helper()
	server := httptest.NewServer(http.HandlerFunc(func(responseWriter http.ResponseWriter, request *http.Request) {
		var named map[string]any
		if errorValue := json.NewDecoder(request.Body).Decode(&named); errorValue != nil {
			t.Fatal(errorValue)
		}
		requester, _ := named["requester"].(string)
		path, _ := named["path"].(string)
		*asked = append(*asked, fileAskedOfTheRelay{relayPath: request.URL.Path, requester: requester, path: path})
		_, _ = responseWriter.Write([]byte(sampleRecording))
	}))
	t.Cleanup(server.Close)
	return server.URL
}

func speechRequest(toolName string, input string) capabilities.ToolInvokeRequest {
	return capabilities.ToolInvokeRequest{
		ToolName: toolName,
		Input:    json.RawMessage(input),
		Context:  capabilities.ToolInvokeContext{RequesterEmail: "sample@example.com"},
	}
}

func speechStatusOf(t *testing.T, answered capabilities.ToolInvokeResponse) speechStatusResult {
	t.Helper()
	var status speechStatusResult
	if errorValue := json.Unmarshal(answered.Result, &status); errorValue != nil {
		t.Fatal(errorValue)
	}
	return status
}

func TestSpeechIsReadyOnlyOnceTheStoreHoldsEveryModel(t *testing.T) {
	ready := Service{Configuration: Configuration{HostAssetStorePath: aStoreHoldingTheSpeechModels(t, everyModelPresent)}}
	preparing := Service{Configuration: Configuration{HostAssetStorePath: aStoreHoldingTheSpeechModels(t, halfOfEachModel)}}

	readyAnswer, _ := ready.invokeSpeechStatusTool(context.Background(), speechRequest("speech_status_get", "{}"))
	preparingAnswer, _ := preparing.invokeSpeechStatusTool(context.Background(), speechRequest("speech_status_get", "{}"))

	if status := speechStatusOf(t, readyAnswer); status.State != "ready" || status.Fraction != 1 || !slices.Equal(status.Languages, []string{"ko", "en"}) {
		t.Fatalf("a store holding every model is ready and names the languages it can be told to hear, got %+v", status)
	}
	status := speechStatusOf(t, preparingAnswer)
	if status.State != "preparing" || status.Fraction < 0.49 || status.Fraction > 0.51 {
		t.Fatalf("a store holding half of each model is preparing at a half, got %+v", status)
	}
}

func TestARecordingIsReadAsTheRequesterAndWrittenDown(t *testing.T) {
	var asked []fileAskedOfTheRelay
	var heard speechHeard
	service := Service{Configuration: Configuration{
		HostAssetStorePath: aStoreHoldingTheSpeechModels(t, everyModelPresent),
		RelayBaseURL:       aRelayHandingOverARecording(t, &asked),
		SpeechServerURL:    aSpeechServer(t, &heard),
	}}

	answered, errorValue := service.invokeSpeechTranscribeTool(context.Background(), speechRequest("speech_transcribe", `{"attachments":["company/person/member/upload/recording.wav"]}`))

	if errorValue != nil || answered.IsError {
		t.Fatalf("the recording is written down, got %v %+v", errorValue, answered)
	}
	if len(asked) != 1 || asked[0].relayPath != relayFileReadPath || asked[0].requester != "sample@example.com" {
		t.Fatalf("the recording is read through the relay as the requester, got %+v", asked)
	}
	if heard.model != blueclaw.SpeechRecognitionModelID || heard.file != sampleRecording {
		t.Fatalf("the speech server hears the recording with its recognition model, got %+v", heard)
	}
	if !strings.Contains(string(answered.Result), `"text":"내일 일정 알려줘"`) {
		t.Fatalf("what was said comes back trimmed, got %s", answered.Result)
	}
}

func TestARecordingIsHeardInTheLanguageNamed(t *testing.T) {
	for input, language := range map[string]string{
		`{"attachments":["company/person/member/upload/recording.wav"],"language":"ko"}`: "ko",
		`{"attachments":["company/person/member/upload/recording.wav"]}`:                 "",
	} {
		var asked []fileAskedOfTheRelay
		var heard speechHeard
		service := Service{Configuration: Configuration{
			HostAssetStorePath: aStoreHoldingTheSpeechModels(t, everyModelPresent),
			RelayBaseURL:       aRelayHandingOverARecording(t, &asked),
			SpeechServerURL:    aSpeechServer(t, &heard),
		}}

		answered, errorValue := service.invokeSpeechTranscribeTool(context.Background(), speechRequest("speech_transcribe", input))

		if errorValue != nil || answered.IsError || heard.language != language {
			t.Fatalf("%s is heard in %q, got %+v %v", input, language, heard, errorValue)
		}
	}
}

func TestNothingIsHeardWhileTheModelsAreStillComing(t *testing.T) {
	var asked []fileAskedOfTheRelay
	var heard speechHeard
	service := Service{Configuration: Configuration{
		HostAssetStorePath: aStoreHoldingTheSpeechModels(t, halfOfEachModel),
		RelayBaseURL:       aRelayHandingOverARecording(t, &asked),
		SpeechServerURL:    aSpeechServer(t, &heard),
	}}

	answered, _ := service.invokeSpeechTranscribeTool(context.Background(), speechRequest("speech_transcribe", `{"attachments":["company/person/member/upload/recording.wav"]}`))

	if !answered.IsError || answered.ErrorCode != speechNotReadyErrorCode || !answered.Retryable {
		t.Fatalf("a recording sent while the models come is refused as not ready yet, got %+v", answered)
	}
	if len(asked) != 0 || heard.model != "" {
		t.Fatalf("nothing is read or heard while the models come, got %+v and %+v", asked, heard)
	}
}

func TestAnAnswerIsReadInTheLanguageItIsWrittenIn(t *testing.T) {
	cases := []struct {
		input    string
		language string
	}{
		{`{"text":"내일 회의는 오후 3시예요.","voice":"M2"}`, "ko"},
		{`{"text":"Your meeting is at three.","voice":"F1"}`, "en"},
		{`{"text":"Your meeting is at three.","voice":"F1","language":"ko"}`, "ko"},
	}
	for _, sample := range cases {
		var heard speechHeard
		service := Service{Configuration: Configuration{
			HostAssetStorePath: aStoreHoldingTheSpeechModels(t, everyModelPresent),
			SpeechServerURL:    aSpeechServer(t, &heard),
		}}

		answered, errorValue := service.invokeSpeechSynthesizeTool(context.Background(), speechRequest("speech_synthesize", sample.input))

		if errorValue != nil || answered.IsError {
			t.Fatalf("%s is read aloud, got %v %+v", sample.input, errorValue, answered)
		}
		if heard.language != sample.language || heard.model != blueclaw.SpeechSynthesisModelID {
			t.Fatalf("%s is read as %s by the synthesis model, got %+v", sample.input, sample.language, heard)
		}
		if !strings.Contains(string(answered.Result), base64.StdEncoding.EncodeToString([]byte("RIFF-spoken-answer"))) {
			t.Fatalf("the spoken audio comes back whole, got %s", answered.Result)
		}
	}
}
