package capabilityd

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
	"github.com/yeomyeonggeori/internkim/internal/llmbackend"
	"github.com/yeomyeonggeori/internkim/internal/modelladder"
	capabilityschema "github.com/yeomyeonggeori/internkim/pkg/capabilityprotocol/jsonschema"
)

func TestDocumentReadReturnsMarkdownFromHelper(t *testing.T) {
	workspacePath := t.TempDir()
	sourcePath := filepath.Join(workspacePath, "docs", "report.pdf")
	writeFileReadTestFile(t, sourcePath, "pdf")
	secretPath := writeOpenRouterSecretForWebToolTest(t, "sk-file")
	var helperRequest fileReadHelperRequest
	helperOutput := []byte(`{"content":"# Report\n\nBody","warnings":["ok"]}`)
	service := Service{
		Configuration: Configuration{
			OpenRouterKeyPath:     secretPath,
			OpenRouterBaseURL:     "https://openrouter.test/api/v1/chat/completions",
			OpenRouterModel:       "openrouter/vision-model",
			BlueclawWorkspacePath: workspacePath,
			FileReadPythonPath:    "/test/python",
		}.WithDefaults(),
		RunCommand: func(ctx context.Context, executable string, arguments []string, environment []string, input []byte) ([]byte, error) {
			if executable != "/test/python" {
				t.Fatalf("unexpected executable: %s", executable)
			}
			if errorValue := json.Unmarshal(input, &helperRequest); errorValue != nil {
				t.Fatal(errorValue)
			}
			return helperOutput, nil
		},
	}

	response, errorValue := service.invokeCapabilityTool(context.Background(), "document_read", strings.NewReader(carryingTheFile(t, workspacePath, `{"input":{"path":"/workspace/docs/report.pdf"}}`)))
	if errorValue != nil {
		t.Fatalf("expected document_read: %v", errorValue)
	}
	if response.IsError || response.Content != "# Report\n\nBody" {
		t.Fatalf("unexpected response: %+v", response)
	}
	if response.Provider != "anydoc" || response.SelectedBackend != capabilities.LLMBackendDevice || response.ToolName != "document_read" || response.Outcome != capabilities.ToolOutcomeSucceeded || response.Effects == nil || len(response.Effects) != 0 {
		t.Fatalf("unexpected response identity: %+v", response)
	}
	if filepath.Base(helperRequest.Path) != filepath.Base(sourcePath) || helperRequest.OCRMode != "never" || helperRequest.OpenRouterAPIKey != "" {
		t.Fatalf("unexpected helper request: %+v", helperRequest)
	}
	var result documentReadResult
	if errorValue := json.Unmarshal(response.Result, &result); errorValue != nil {
		t.Fatal(errorValue)
	}
	if result.Path != "/workspace/docs/report.pdf" || result.Format != "markdown" || result.Backend != "anydoc" || len(result.Warnings) != 1 {
		t.Fatalf("unexpected result: %+v", result)
	}
	if result.Status != "ok" || result.Truncated {
		t.Fatalf("unexpected result status: %+v", result)
	}

	helperOutput = []byte(`{"content":"# Report\n\nBody"}`)
	response, errorValue = service.invokeCapabilityTool(context.Background(), "document_read", strings.NewReader(carryingTheFile(t, workspacePath, `{"input":{"path":"/workspace/docs/report.pdf"}}`)))
	if errorValue != nil {
		t.Fatalf("expected document_read without warnings: %v", errorValue)
	}
	result = documentReadResult{}
	if errorValue := json.Unmarshal(response.Result, &result); errorValue != nil {
		t.Fatal(errorValue)
	}
	if result.Warnings == nil || len(result.Warnings) != 0 {
		t.Fatalf("expected an empty warnings array, got %+v", result.Warnings)
	}
	descriptor, isFound := capabilityToolDescriptorFor("document_read")
	if !isFound {
		t.Fatal("document_read descriptor is missing")
	}
	if _, errorValue := capabilityschema.ValidateResult(descriptor.ResultContract.Schema, response.Result); errorValue != nil {
		t.Fatalf("document_read result violates its contract: %v", errorValue)
	}
}

func TestDocumentReadRejectsUnsupportedInputFields(t *testing.T) {
	service := Service{Configuration: Configuration{BlueclawWorkspacePath: t.TempDir()}.WithDefaults()}
	for _, input := range []string{
		`{"input":{"path":"/workspace/report.pdf","materialID":"material-1"}}`,
		`{"input":{"path":"/workspace/report.pdf","unexpected":true}}`,
		`{"input":{"path":"/workspace/report.pdf","maxPages":0}}`,
		`{"input":{"path":"/workspace/report.pdf","maxOutputBytes":0}}`,
	} {
		response, errorValue := service.invokeCapabilityTool(context.Background(), "document_read", strings.NewReader(input))
		if errorValue != nil {
			t.Fatalf("expected structured input error: %v", errorValue)
		}
		if !response.IsError || response.ErrorCode != "invalid_input" {
			t.Fatalf("expected invalid input response, got %+v", response)
		}
		if response.Provider != "internkim" || response.SelectedBackend != capabilities.ExecutionModeDevice || response.ToolName != "document_read" || response.Outcome != capabilities.ToolOutcomeFailed || len(response.Effects) != 0 {
			t.Fatalf("unexpected document error identity: %+v", response)
		}
	}
}

// This daemon runs as root beside the workspace and never opens it. Naming a
// file — anybody's, however sensitive — gets nothing, because reading happens
// where the person's own identity exists and only their content arrives here.
// Blocking these names by matching the strings is what this replaces: a filter
// that refuses what somebody may in fact read, and cannot be trusted for what
// they may not.
func TestDocumentReadOpensNothingItWasMerelyToldAbout(t *testing.T) {
	workspacePath := t.TempDir()
	secretPath := writeOpenRouterSecretForWebToolTest(t, "sk-file")
	wasCalled := false
	service := Service{
		Configuration: Configuration{
			OpenRouterKeyPath:     secretPath,
			BlueclawWorkspacePath: workspacePath,
		}.WithDefaults(),
		RunCommand: func(ctx context.Context, executable string, arguments []string, environment []string, input []byte) ([]byte, error) {
			wasCalled = true
			return nil, nil
		},
	}

	for _, input := range []string{
		`{"input":{"path":"/etc/passwd"}}`,
		`{"input":{"path":"/workspace/../etc/passwd"}}`,
		`{"input":{"path":"/workspace/.blueclaw/config/runtime.json"}}`,
	} {
		response, errorValue := service.invokeCapabilityTool(context.Background(), "document_read", strings.NewReader(input))
		if errorValue != nil {
			t.Fatalf("expected structured error response: %v", errorValue)
		}
		if !response.IsError || response.ErrorCode != "file_not_carried" || wasCalled {
			t.Fatalf("expected the file to be refused for not being carried, response=%+v called=%v", response, wasCalled)
		}
	}
}

func TestDocumentReadFallsBackToNoOCRWithoutOpenRouterKey(t *testing.T) {
	workspacePath := t.TempDir()
	sourcePath := filepath.Join(workspacePath, "notes.txt")
	writeFileReadTestFile(t, sourcePath, "hello")
	service := Service{
		Configuration: Configuration{
			OpenRouterKeyPath:     filepath.Join(t.TempDir(), "missing"),
			BlueclawWorkspacePath: workspacePath,
			FileReadPythonPath:    "/test/python",
		}.WithDefaults(),
		RunCommand: func(ctx context.Context, executable string, arguments []string, environment []string, input []byte) ([]byte, error) {
			return []byte(`{"content":"hello"}`), nil
		},
	}

	response, errorValue := service.invokeCapabilityTool(context.Background(), "document_read", strings.NewReader(carryingTheFile(t, workspacePath, `{"input":{"path":"/workspace/notes.txt"}}`)))
	if errorValue != nil {
		t.Fatalf("expected document_read without OCR: %v", errorValue)
	}
	if response.IsError || response.Content != "hello" {
		t.Fatalf("unexpected response: %+v", response)
	}
}

func TestDocumentReadUsesNoOCRForHTMLWithOpenRouterKey(t *testing.T) {
	workspacePath := t.TempDir()
	sourcePath := filepath.Join(workspacePath, "index.html")
	writeFileReadTestFile(t, sourcePath, "<h1>HTML Title</h1>")
	secretPath := writeOpenRouterSecretForWebToolTest(t, "sk-file")
	var helperRequest fileReadHelperRequest
	service := Service{
		Configuration: Configuration{
			OpenRouterKeyPath:     secretPath,
			OpenRouterBaseURL:     "https://openrouter.test/api/v1/chat/completions",
			OpenRouterModel:       "openrouter/vision-model",
			BlueclawWorkspacePath: workspacePath,
			FileReadPythonPath:    "/test/python",
		}.WithDefaults(),
		RunCommand: func(ctx context.Context, executable string, arguments []string, environment []string, input []byte) ([]byte, error) {
			if errorValue := json.Unmarshal(input, &helperRequest); errorValue != nil {
				t.Fatal(errorValue)
			}
			return []byte(`{"content":"# HTML Title"}`), nil
		},
	}

	response, errorValue := service.invokeCapabilityTool(context.Background(), "document_read", strings.NewReader(carryingTheFile(t, workspacePath, `{"input":{"path":"/workspace/index.html"}}`)))
	if errorValue != nil {
		t.Fatalf("expected document_read: %v", errorValue)
	}
	if response.IsError || response.Content != "# HTML Title" {
		t.Fatalf("unexpected response: %+v", response)
	}
	if filepath.Base(helperRequest.Path) != filepath.Base(sourcePath) || helperRequest.OCRMode != "never" || helperRequest.OpenRouterAPIKey != "" {
		t.Fatalf("expected HTML to use no-OCR conversion, got %+v", helperRequest)
	}
}

func TestFileReadHelperIgnoresStderrNoise(t *testing.T) {
	workspacePath := t.TempDir()
	pythonPath := filepath.Join(workspacePath, "fake-python")
	writeFileReadTestFile(t, pythonPath, "#!/bin/sh\nprintf '\\033[32mnoise\\033[0m\\n' >&2\nprintf '{\"content\":\"# Clean\"}'\n")
	if errorValue := os.Chmod(pythonPath, 0o755); errorValue != nil {
		t.Fatal(errorValue)
	}
	service := Service{
		Configuration: Configuration{
			BlueclawWorkspacePath: workspacePath,
			FileReadPythonPath:    pythonPath,
		}.WithDefaults(),
	}

	response, errorValue := service.runFileReadHelper(context.Background(), fileReadHelperRequest{PythonPath: pythonPath, Path: filepath.Join(workspacePath, "document.html")})
	if errorValue != nil {
		t.Fatalf("expected stderr noise to be ignored: %v", errorValue)
	}
	if response.Content != "# Clean" {
		t.Fatalf("unexpected response: %+v", response)
	}
}

func TestAMissingConversionEnvironmentSaysToReinstallAndTriesNoOtherPython(t *testing.T) {
	workspacePath := t.TempDir()
	missingPythonPath := filepath.Join(workspacePath, "document-venv", "bin", "python")
	service := Service{
		Configuration: Configuration{
			BlueclawWorkspacePath: workspacePath,
			FileReadPythonPath:    missingPythonPath,
		}.WithDefaults(),
	}

	_, _, _, errorValue := service.convertDocument(context.Background(), filepath.Join(workspacePath, "report.docx"), 0, "")
	if errorValue == nil {
		t.Fatal("a conversion with no environment succeeded")
	}
	if !strings.Contains(errorValue.Error(), "no document conversion environment at "+missingPythonPath) ||
		!strings.Contains(errorValue.Error(), "reinstall the package") {
		t.Fatalf("the error does not say which environment is missing and how to get it back: %v", errorValue)
	}
	if strings.Contains(errorValue.Error(), "builtin-skills-venv") {
		t.Fatalf("the conversion fell back to another interpreter: %v", errorValue)
	}
}

func TestDocumentReadFallsBackToOCRWhenLocalExtractionNeedsIt(t *testing.T) {
	workspacePath := t.TempDir()
	writeFileReadTestFile(t, filepath.Join(workspacePath, "scan.pdf"), "pdf")
	secretPath := writeOpenRouterSecretForWebToolTest(t, "sk-file")
	helperRequests := []fileReadHelperRequest{}
	service := Service{
		Configuration: Configuration{
			OpenRouterKeyPath:     secretPath,
			OpenRouterBaseURL:     "https://openrouter.test/api/v1/chat/completions",
			OpenRouterModel:       "openrouter/vision-model",
			BlueclawWorkspacePath: workspacePath,
			FileReadPythonPath:    "/test/python",
		}.WithDefaults(),
		RunCommand: func(ctx context.Context, executable string, arguments []string, environment []string, input []byte) ([]byte, error) {
			var helperRequest fileReadHelperRequest
			if errorValue := json.Unmarshal(input, &helperRequest); errorValue != nil {
				t.Fatal(errorValue)
			}
			helperRequests = append(helperRequests, helperRequest)
			if helperRequest.OCRMode == "never" {
				return []byte(`{"content":"","errorCode":"ocr_required","message":"PDF has no extractable text"}`), nil
			}
			return []byte(`{"content":"scanned text"}`), nil
		},
	}

	response, errorValue := service.invokeCapabilityTool(context.Background(), "document_read", strings.NewReader(carryingTheFile(t, workspacePath, `{"input":{"path":"/workspace/scan.pdf"}}`)))
	if errorValue != nil {
		t.Fatalf("expected document_read: %v", errorValue)
	}
	if response.IsError || response.Content != "scanned text" || len(helperRequests) != 2 {
		t.Fatalf("unexpected response: %+v", response)
	}
	if helperRequests[1].OpenRouterAPIKey != "sk-file" || helperRequests[1].OpenRouterBaseURL != "https://openrouter.test/api/v1" || helperRequests[1].OpenRouterModel != "openrouter/vision-model" {
		t.Fatalf("unexpected OCR helper request: %+v", helperRequests[1])
	}
	var result documentReadResult
	if errorValue := json.Unmarshal(response.Result, &result); errorValue != nil {
		t.Fatal(errorValue)
	}
	if result.Backend != "openrouter" || result.Model != "openrouter/vision-model" {
		t.Fatalf("unexpected OCR result identity: %+v", result)
	}
}

func TestDocumentReadReportsLocalFailureWhenOCRIsUnavailable(t *testing.T) {
	workspacePath := t.TempDir()
	writeFileReadTestFile(t, filepath.Join(workspacePath, "scan.pdf"), "pdf")
	callCount := 0
	service := Service{
		Configuration: Configuration{
			OpenRouterKeyPath:     filepath.Join(t.TempDir(), "missing"),
			BlueclawWorkspacePath: workspacePath,
			FileReadPythonPath:    "/test/python",
		}.WithDefaults(),
		RunCommand: func(ctx context.Context, executable string, arguments []string, environment []string, input []byte) ([]byte, error) {
			callCount++
			return []byte(`{"content":"","errorCode":"ocr_required","message":"PDF has no extractable text"}`), nil
		},
	}

	response, errorValue := service.invokeCapabilityTool(context.Background(), "document_read", strings.NewReader(carryingTheFile(t, workspacePath, `{"input":{"path":"/workspace/scan.pdf"}}`)))
	if errorValue != nil {
		t.Fatalf("expected structured error response: %v", errorValue)
	}
	if !response.IsError || callCount != 1 || !strings.Contains(response.Message, "ocr_required") {
		t.Fatalf("unexpected response: %+v", response)
	}
}

func TestDocumentReadTruncatesLargeOutput(t *testing.T) {
	workspacePath := t.TempDir()
	writeFileReadTestFile(t, filepath.Join(workspacePath, "large.txt"), "large")
	secretPath := writeOpenRouterSecretForWebToolTest(t, "sk-file")
	service := Service{
		Configuration: Configuration{
			OpenRouterKeyPath:     secretPath,
			BlueclawWorkspacePath: workspacePath,
			FileReadPythonPath:    "/test/python",
		}.WithDefaults(),
		RunCommand: func(ctx context.Context, executable string, arguments []string, environment []string, input []byte) ([]byte, error) {
			content, _ := json.Marshal(map[string]string{"content": strings.Repeat("한", 900)})
			return content, nil
		},
	}

	response, errorValue := service.invokeCapabilityTool(context.Background(), "document_read", strings.NewReader(carryingTheFile(t, workspacePath, `{"input":{"path":"/workspace/large.txt","maxOutputBytes":1200}}`)))
	if errorValue != nil {
		t.Fatalf("expected document_read: %v", errorValue)
	}
	var result documentReadResult
	if errorValue := json.Unmarshal(response.Result, &result); errorValue != nil {
		t.Fatal(errorValue)
	}
	if !result.Truncated || len([]byte(result.Content)) > 1200 || !strings.HasSuffix(result.Content, "한") {
		t.Fatalf("expected unicode-safe truncation, got bytes=%d result=%+v", len([]byte(result.Content)), result)
	}
}

func TestDocumentReadHelperFailureReturnsStructuredFacts(t *testing.T) {
	workspacePath := t.TempDir()
	writeFileReadTestFile(t, filepath.Join(workspacePath, "broken.pdf"), "pdf")
	secretPath := writeOpenRouterSecretForWebToolTest(t, "sk-file")
	service := Service{
		Configuration: Configuration{
			OpenRouterKeyPath:     secretPath,
			BlueclawWorkspacePath: workspacePath,
			FileReadPythonPath:    "/test/python",
		}.WithDefaults(),
		RunCommand: func(ctx context.Context, executable string, arguments []string, environment []string, input []byte) ([]byte, error) {
			return []byte("conversion failed"), errors.New("exit status 1")
		},
	}

	response, errorValue := service.invokeCapabilityTool(context.Background(), "document_read", strings.NewReader(carryingTheFile(t, workspacePath, `{"input":{"path":"/workspace/broken.pdf"}}`)))
	if errorValue != nil {
		t.Fatalf("expected structured error response: %v", errorValue)
	}
	if !response.IsError || response.ErrorCode != "document_read_failed" || response.FailureStage != "document_conversion" || !strings.Contains(response.Message, "conversion failed") {
		t.Fatalf("unexpected response: %+v", response)
	}
}

func TestImageReadReturnsImageAttachment(t *testing.T) {
	workspacePath := t.TempDir()
	imageDocument := []byte{0x89, 'P', 'N', 'G', '\r', '\n', 0x1a, '\n', 0, 0, 0, 0}
	imagePath := filepath.Join(workspacePath, "uploads", "screen.png")
	writeFileReadTestFile(t, imagePath, string(imageDocument))
	service := Service{Configuration: Configuration{
		BlueclawWorkspacePath: workspacePath,
	}.WithDefaults()}

	response, errorValue := service.invokeCapabilityTool(context.Background(), "image_read", strings.NewReader(carryingTheFile(t, workspacePath, `{"input":{"path":"/workspace/uploads/screen.png"}}`)))
	if errorValue != nil {
		t.Fatalf("expected image_read: %v", errorValue)
	}
	var result workspaceImageResult
	if errorValue := json.Unmarshal(response.Result, &result); errorValue != nil {
		t.Fatal(errorValue)
	}
	if response.IsError || len(result.Attachments) != 1 || response.Provider != "workspace" || response.SelectedBackend != capabilities.LLMBackendDevice || response.ToolName != "image_read" || response.Outcome != capabilities.ToolOutcomeSucceeded || response.Effects == nil || len(response.Effects) != 0 {
		t.Fatalf("unexpected response: %+v", response)
	}
	attachment := result.Attachments[0]
	if result.Status != "ok" || result.Path != "/workspace/uploads/screen.png" || attachment.DevicePath != "/workspace/uploads/screen.png" || attachment.Filename != "screen.png" || attachment.ContentType != "image/png" || attachment.SizeBytes != int64(len(imageDocument)) || attachment.ContentBase64 != base64.StdEncoding.EncodeToString(imageDocument) {
		t.Fatalf("unexpected image attachment: %+v", attachment)
	}
}

func TestImageReadRejectsUnsupportedInputFields(t *testing.T) {
	service := Service{Configuration: Configuration{BlueclawWorkspacePath: t.TempDir()}.WithDefaults()}
	for _, input := range []string{
		`{"input":{"path":"/workspace/screen.png","materialID":"material-1"}}`,
		`{"input":{"path":"/workspace/screen.png","unexpected":true}}`,
	} {
		response, errorValue := service.invokeCapabilityTool(context.Background(), "image_read", strings.NewReader(input))
		if errorValue != nil {
			t.Fatalf("expected structured input error: %v", errorValue)
		}
		if !response.IsError || response.ErrorCode != "invalid_input" {
			t.Fatalf("expected invalid input response, got %+v", response)
		}
		if response.Provider != "internkim" || response.SelectedBackend != capabilities.ExecutionModeDevice || response.ToolName != "image_read" || response.Outcome != capabilities.ToolOutcomeFailed || len(response.Effects) != 0 {
			t.Fatalf("unexpected image error identity: %+v", response)
		}
	}
}

func writeFileReadTestFile(t *testing.T, path string, content string) {
	t.Helper()
	if errorValue := os.MkdirAll(filepath.Dir(path), 0o700); errorValue != nil {
		t.Fatal(errorValue)
	}
	if errorValue := os.WriteFile(path, []byte(content), 0o600); errorValue != nil {
		t.Fatal(errorValue)
	}
}

// The caller reads a person's file where their identity exists and sends its
// content; this daemon is handed the file, never a place to find one. A test
// stands in for that caller.
func carryingTheFile(t *testing.T, workspacePath string, body string) string {
	t.Helper()
	document := map[string]any{}
	if errorValue := json.Unmarshal([]byte(body), &document); errorValue != nil {
		t.Fatal(errorValue)
	}
	input, _ := document["input"].(map[string]any)
	agentPath, _ := input["path"].(string)
	content, errorValue := os.ReadFile(filepath.Join(workspacePath, strings.TrimPrefix(agentPath, "/workspace/")))
	if errorValue != nil {
		content = nil
	}
	document["transport"] = map[string]any{
		"workspaceFile": map[string]any{
			"workspacePath": agentPath,
			"filename":      filepath.Base(agentPath),
			"contentBase64": base64.StdEncoding.EncodeToString(content),
		},
	}
	carried, errorValue := json.Marshal(document)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	return string(carried)
}

func TestOCROffersTheLadderAfterItsModelInTheSameRequest(t *testing.T) {
	service := Service{Configuration: Configuration{
		OpenRouterKeyPath: writeOpenRouterSecretForWebToolTest(t, "sk-file"),
		OpenRouterBaseURL: "https://openrouter.test/api/v1/chat/completions",
		OpenRouterModel:   modelladder.PrimaryModel,
	}.WithDefaults()}

	attempt, isAttempted := service.documentOCRAttempt("/workspace/scan.pdf", 1, "")

	if !isAttempted {
		t.Fatal("a configured key must let OCR run")
	}
	if !slices.Equal(attempt.Request.OpenRouterModels, llmbackend.OfferedModels(modelladder.PrimaryModel)) || len(attempt.Request.OpenRouterModels) < 2 {
		t.Fatalf("OCR asks the primary model, which may have no provider, so it must offer the ladder after it too, got %v", attempt.Request.OpenRouterModels)
	}
}
