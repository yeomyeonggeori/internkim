package browser

import (
	"context"
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestADeviceBrowserPageCannotReachTheHostsOwnNetwork(t *testing.T) {
	executablePath := os.Getenv("INTERNKIM_TEST_MOLI")
	if executablePath == "" {
		t.Skip("INTERNKIM_TEST_MOLI names a moli binary to start")
	}
	hostService := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, _ *http.Request) {
		writer.Header().Set("Access-Control-Allow-Origin", "*")
		_, _ = writer.Write([]byte("reached"))
	}))
	t.Cleanup(hostService.Close)
	requesterBrowser := launchTestDeviceBrowser(t, executablePath, "requester")
	otherPersonsBrowser := launchTestDeviceBrowser(t, executablePath, "other-person")
	otherPersonsDevtools, errorValue := devtoolsBrowserSocketURL(context.Background(), otherPersonsBrowser)
	if errorValue != nil {
		t.Fatal(errorValue)
	}

	cases := map[string]string{
		"another person's browser": fmt.Sprintf(`new Promise(resolve => {
			const socket = new WebSocket(%q);
			socket.onopen = () => resolve("reached");
			socket.onerror = () => resolve("blocked");
			setTimeout(() => resolve("blocked"), 3000);
		})`, otherPersonsDevtools),
		"a service on the host": fmt.Sprintf(`fetch(%q).then(response => response.text()).catch(() => "blocked")`, hostService.URL),
	}
	for name, script := range cases {
		t.Run(name, func(t *testing.T) {
			if outcome := evaluateInDeviceBrowserPage(t, requesterBrowser, script); outcome != "blocked" {
				t.Fatalf("a page in the requester's device browser reached %s: %q", name, outcome)
			}
		})
	}
}

func TestAnElementAPageAddsOrShowsAfterItLoadedHasASizeToClick(t *testing.T) {
	browser := launchTestDeviceBrowser(t, testMoli(t), "requester")
	for name, change := range map[string]string{
		"added":            `document.body.append(button)`,
		"no longer hidden": `button.hidden = true; document.body.append(button); await later(); button.hidden = false`,
	} {
		script := `(async () => {
			const later = () => new Promise(resolve => setTimeout(resolve, 200));
			const button = Object.assign(document.createElement('button'), { textContent: 'Next' });
			document.body.getBoundingClientRect();
			` + change + `;
			await later();
			return button.getBoundingClientRect().width > 0 ? 'has a size' : 'has no size';
		})()`
		if outcome := evaluateInDeviceBrowserPage(t, browser, script); outcome != "has a size" {
			t.Errorf("a button that is %s answered %q, and agent-browser refuses to click what has no size", name, outcome)
		}
	}
}

func launchTestDeviceBrowser(t *testing.T, executablePath string, memberKey string) DeviceBrowser {
	t.Helper()
	port, token := freeTestPort(t), newDevtoolsToken()
	running, errorValue := LaunchDeviceBrowserProcess(context.Background(), testLaunchOf(t, executablePath, memberKey, port, token))
	if errorValue != nil {
		t.Fatalf("expected moli to start: %v", errorValue)
	}
	t.Cleanup(running.Stop)
	return DeviceBrowser{DevtoolsURL: fmt.Sprintf("http://127.0.0.1:%d", port), Token: token, SessionName: "internkim-test-" + memberKey}
}

func testLaunchOf(t *testing.T, executablePath string, memberKey string, port int, token string) DeviceBrowserLaunch {
	t.Helper()
	memberDirectory := filepath.Join(t.TempDir(), "members", memberKey)
	return DeviceBrowserLaunch{
		ExecutablePath:   executablePath,
		Port:             port,
		MemberDirectory:  memberDirectory,
		ProfileDirectory: filepath.Join(memberDirectory, "profile"),
		CacheDirectory:   filepath.Join(memberDirectory, "cache"),
		LogPath:          filepath.Join(memberDirectory, "moli.log"),
		Token:            token,
	}
}

func freeTestPort(t *testing.T) int {
	t.Helper()
	listener, errorValue := net.Listen("tcp", "127.0.0.1:0")
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	defer listener.Close()
	return listener.Addr().(*net.TCPAddr).Port
}

func evaluateInDeviceBrowserPage(t *testing.T, browser DeviceBrowser, script string) string {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	connection, errorValue := dialDevtools(ctx, browser)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	defer connection.close()
	sessionID, errorValue := connection.attachToAPage(ctx)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	evaluated, errorValue := connection.call(ctx, sessionID, "Runtime.evaluate", map[string]any{"expression": script, "awaitPromise": true, "returnByValue": true})
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	var outcome struct {
		Result struct {
			Value string `json:"value"`
		} `json:"result"`
	}
	if errorValue := json.Unmarshal(evaluated, &outcome); errorValue != nil {
		t.Fatal(errorValue)
	}
	return outcome.Result.Value
}
