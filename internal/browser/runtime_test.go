package browser

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func fakeAgentBrowser(t *testing.T, script string) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "agent-browser")
	if errorValue := os.WriteFile(path, []byte("#!/bin/sh\n"+script), 0o755); errorValue != nil {
		t.Fatal(errorValue)
	}
	return path
}

func TestACommandLineRunsInTheRequestersOwnSessionAndBrowser(t *testing.T) {
	runtime := AgentBrowserRuntime{
		CommandPath: fakeAgentBrowser(t, "echo \"$@\"\n"),
		CDPURL:      "http://127.0.0.1:9231/",
		SessionName: "internkim-device-1",
	}
	output, errorValue := runtime.RunCommandLine(context.Background(), []string{"click", "@e3", "--json"})
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	want := "--session internkim-device-1 --cdp http://127.0.0.1:9231 --session-name internkim-device-1 click @e3 --json"
	if strings.TrimSpace(string(output)) != want {
		t.Fatalf("ran %q", output)
	}
}

func TestACommandThatFailsStillAnswersWithWhatItPrinted(t *testing.T) {
	runtime := AgentBrowserRuntime{
		CommandPath: fakeAgentBrowser(t, "echo '{\"success\":false,\"error\":\"Element not found\"}'\nexit 1\n"),
		SessionName: "internkim-device-1",
	}
	output, errorValue := runtime.RunCommandLine(context.Background(), []string{"click", "@e99", "--json"})
	if errorValue != nil || !strings.Contains(string(output), "Element not found") {
		t.Fatalf("answered %q, %v", output, errorValue)
	}
}

func TestAMissingProgramIsNamed(t *testing.T) {
	runtime := AgentBrowserRuntime{CommandPath: filepath.Join(t.TempDir(), "absent"), SessionName: "internkim-device-1"}
	if _, errorValue := runtime.RunCommandLine(context.Background(), []string{"snapshot"}); errorValue == nil {
		t.Fatal("a program that is not there ran")
	}
}

func TestOpeningAPageThatFailsSaysWhy(t *testing.T) {
	runtime := AgentBrowserRuntime{
		CommandPath: fakeAgentBrowser(t, "echo '{\"success\":false,\"error\":\"net::ERR_NAME_NOT_RESOLVED\"}'\nexit 1\n"),
		SessionName: "internkim-device-1",
	}
	errorValue := runtime.Open(context.Background(), "https://unknown.example")
	if errorValue == nil || !strings.Contains(errorValue.Error(), "ERR_NAME_NOT_RESOLVED") {
		t.Fatalf("answered %v", errorValue)
	}
}

func TestTheCurrentAddressIsReadFromTheEnvelope(t *testing.T) {
	runtime := AgentBrowserRuntime{
		CommandPath: fakeAgentBrowser(t, "echo 'a notice first'\necho '{\"success\":true,\"data\":{\"url\":\"https://example.com/a\"}}'\n"),
		SessionName: "internkim-device-1",
	}
	address, errorValue := runtime.CurrentURL(context.Background())
	if errorValue != nil || address != "https://example.com/a" {
		t.Fatalf("read %q, %v", address, errorValue)
	}
}
