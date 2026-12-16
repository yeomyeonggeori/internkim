package browser

import (
	"context"
	"encoding/json"
	"net/http"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"
)

func devtoolsVersionStatus(devtoolsURL string, token string) int {
	request, errorValue := http.NewRequest(http.MethodGet, devtoolsURL+"/json/version", nil)
	if errorValue != nil {
		return 0
	}
	if token != "" {
		request.Header.Set("Authorization", devtoolsAuthorizationOf(token))
	}
	response, errorValue := deviceBrowserHTTPClient.Do(request)
	if errorValue != nil {
		return 0
	}
	response.Body.Close()
	return response.StatusCode
}

func testMoli(t *testing.T) string {
	t.Helper()
	executablePath := os.Getenv("INTERNKIM_TEST_MOLI")
	if executablePath == "" {
		t.Skip("INTERNKIM_TEST_MOLI names a moli binary to start")
	}
	return executablePath
}

func TestADeviceBrowserAnswersNobodyWithoutItsToken(t *testing.T) {
	browser := launchTestDeviceBrowser(t, testMoli(t), "requester")

	for name, token := range map[string]string{"no token": "", "another browser's token": newDevtoolsToken()} {
		if status := devtoolsVersionStatus(browser.DevtoolsURL, token); status != http.StatusUnauthorized {
			t.Fatalf("with %s the device browser answered %d", name, status)
		}
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	_, response, errorValue := websocket.Dial(ctx, "ws"+strings.TrimPrefix(browser.DevtoolsURL, "http")+devtoolsBrowserPath+devtoolsGateBrowserName, nil)
	if errorValue == nil || response == nil || response.StatusCode != http.StatusUnauthorized {
		t.Fatalf("the device browser's socket opened without its token: %v", errorValue)
	}
	if status := devtoolsVersionStatus(browser.DevtoolsURL, browser.Token); status != http.StatusOK {
		t.Fatalf("with its own token the device browser answered %d", status)
	}
}

func TestTheShownPageIsTheOneTheBrowserShowsAndItsSocketSpeaksForIt(t *testing.T) {
	browser := launchTestDeviceBrowser(t, testMoli(t), "shown")
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	connection, errorValue := dialDevtools(ctx, browser)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	defer connection.close()
	shownAddress := "data:text/html,<p>shown"
	shownTarget := createTestPage(ctx, t, connection, shownAddress)
	createTestPage(ctx, t, connection, "data:text/html,<p>opened later")
	if _, errorValue := connection.call(ctx, "", "Target.activateTarget", map[string]any{"targetId": shownTarget}); errorValue != nil {
		t.Fatal(errorValue)
	}

	shown, errorValue := ReadShownPage(ctx, browser)
	if errorValue != nil || shown.URL != shownAddress {
		t.Fatalf("read %+v as the shown page (%v)", shown, errorValue)
	}
	page, _, errorValue := websocket.Dial(ctx, shown.SocketURL, &websocket.DialOptions{HTTPHeader: browser.DevtoolsHeader()})
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	defer page.CloseNow()
	if address := evaluateOnPageSocket(ctx, t, page, "location.href"); address != shownAddress {
		t.Fatalf("the page socket answered from %q", address)
	}
}

func createTestPage(ctx context.Context, t *testing.T, connection *devtoolsConnection, address string) string {
	t.Helper()
	answer, errorValue := connection.call(ctx, "", "Target.createTarget", map[string]any{"url": address})
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	return targetIDOf(answer)
}

func evaluateOnPageSocket(ctx context.Context, t *testing.T, page *websocket.Conn, expression string) string {
	t.Helper()
	command, _ := json.Marshal(map[string]any{"id": 1, "method": "Runtime.evaluate", "params": map[string]any{"expression": expression, "returnByValue": true}})
	if errorValue := page.Write(ctx, websocket.MessageText, command); errorValue != nil {
		t.Fatal(errorValue)
	}
	for {
		_, document, errorValue := page.Read(ctx)
		if errorValue != nil {
			t.Fatal(errorValue)
		}
		var answer struct {
			ID        int    `json:"id"`
			SessionID string `json:"sessionId"`
			Result    struct {
				Result struct {
					Value string `json:"value"`
				} `json:"result"`
			} `json:"result"`
		}
		if json.Unmarshal(document, &answer) != nil || answer.ID != 1 {
			continue
		}
		if answer.SessionID != "" {
			t.Fatalf("a page socket answered with a session: %s", document)
		}
		return answer.Result.Result.Value
	}
}

func TestAgentBrowserDrivesTheDeviceBrowserThroughItsGate(t *testing.T) {
	executablePath, agentBrowserPath := testMoli(t), os.Getenv("INTERNKIM_AGENT_BROWSER_PATH")
	if agentBrowserPath == "" {
		t.Skip("INTERNKIM_AGENT_BROWSER_PATH names the agent-browser to drive the device browser with")
	}
	t.Setenv("HOME", agentBrowserHome(t))
	browser := launchTestDeviceBrowser(t, executablePath, "agent-browser")
	runtime := AgentBrowserRuntime{CommandPath: agentBrowserPath, CDPURL: browser.DevtoolsURL, CDPToken: browser.Token, SessionName: browser.SessionName}
	t.Cleanup(func() { _ = runtime.CloseSession(context.Background()) })
	ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
	defer cancel()

	opened, errorValue := runtime.RunCommandLine(ctx, []string{"open", "data:text/html,<h1>Behind the gate</h1>", "--json"})
	if errorValue != nil || !strings.Contains(string(opened), `"success":true`) {
		t.Fatalf("agent-browser could not open a page through the gate: %s (%v)", opened, errorValue)
	}
	snapshot, errorValue := runtime.RunCommandLine(ctx, []string{"snapshot", "--json"})
	if errorValue != nil || !strings.Contains(string(snapshot), "Behind the gate") {
		t.Fatalf("agent-browser read %s (%v)", snapshot, errorValue)
	}
}

func agentBrowserHome(t *testing.T) string {
	t.Helper()
	home, errorValue := os.MkdirTemp("/tmp", "agent-browser-")
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	t.Cleanup(func() { _ = os.RemoveAll(home) })
	return home
}
