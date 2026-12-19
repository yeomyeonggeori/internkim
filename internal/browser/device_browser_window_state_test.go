package browser

import (
	"context"
	"net"
	"os"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"
)

func TestChromeKeepsTheRequestersHomeSoItsKeychainAndPasskeysStayReachable(t *testing.T) {
	launch := DeviceBrowserLaunch{Kind: ChromeBrowser, ProfileDirectory: "/state/profile", CacheDirectory: "/state/cache", MemberDirectory: "/state"}

	arguments := deviceBrowserArguments(launch)
	environment := deviceBrowserEnvironment(launch)

	for _, wanted := range []string{"--remote-debugging-pipe", "--user-data-dir=/state/profile", "--disk-cache-dir=/state/cache"} {
		if !slices.Contains(arguments, wanted) {
			t.Fatalf("chrome starts with %v, missing %s", arguments, wanted)
		}
	}
	if slices.Contains(environment, "HOME=/state") {
		t.Fatal("chrome was given the member directory as its home")
	}
	if !slices.Contains(deviceBrowserEnvironment(DeviceBrowserLaunch{MemberDirectory: "/state"}), "HOME=/state") {
		t.Fatal("moli no longer keeps its home in the member directory")
	}
}

func TestARealChromeStartsMinimizedComesForwardAndGoesAwayAgain(t *testing.T) {
	chromePath := os.Getenv("INTERNKIM_TEST_CHROME")
	if chromePath == "" {
		t.Skip("INTERNKIM_TEST_CHROME names the Chrome executable this runs")
	}
	directory, errorValue := os.MkdirTemp("", "chrome")
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	t.Cleanup(func() { os.RemoveAll(directory) })
	launch := DeviceBrowserLaunch{Kind: ChromeBrowser, ExecutablePath: chromePath, Port: unusedPort(t), MemberDirectory: directory + "/member",
		ProfileDirectory: directory + "/member/profile", CacheDirectory: directory + "/member/cache", LogPath: directory + "/member/chrome.log", Token: "token-of-the-test"}
	ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
	defer cancel()

	running, errorValue := LaunchDeviceBrowserProcess(ctx, launch)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	t.Cleanup(running.Stop)
	opened := DeviceBrowser{DevtoolsURL: "http://127.0.0.1:" + strconv.Itoa(launch.Port), Token: launch.Token}

	started := windowStatesOf(ctx, t, opened)
	bounds, errorValue := ShowWindows(ctx, opened)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	shown := windowStatesOf(ctx, t, opened)
	if errorValue := HideWindows(ctx, opened); errorValue != nil {
		t.Fatal(errorValue)
	}
	hidden := windowStatesOf(ctx, t, opened)

	if started != "minimized" || shown != "normal" || hidden != "minimized" {
		t.Fatalf("the window was %s at start, %s when shown, %s when hidden", started, shown, hidden)
	}
	if bounds.Width <= 0 || bounds.Height <= 0 {
		t.Fatalf("the shown window was placed at %+v, with no size to put a bar over", bounds)
	}
}

func windowStatesOf(ctx context.Context, t *testing.T, opened DeviceBrowser) string {
	t.Helper()
	connection, errorValue := dialDevtools(ctx, opened)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	defer connection.close()
	windows, errorValue := windowsOf(ctx, connection)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	states := []string{}
	for _, windowID := range windows {
		answer, errorValue := connection.browserCall(ctx, "Browser.getWindowBounds", map[string]any{"windowId": windowID})
		if errorValue != nil {
			t.Fatal(errorValue)
		}
		for _, state := range []string{windowMinimized, windowNormal, "maximized", "fullscreen"} {
			if strings.Contains(string(answer), `"windowState":"`+state+`"`) {
				states = append(states, state)
			}
		}
	}
	return strings.Join(states, ",")
}

func unusedPort(t *testing.T) int {
	t.Helper()
	listener, errorValue := net.Listen("tcp", "127.0.0.1:0")
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	defer listener.Close()
	return listener.Addr().(*net.TCPAddr).Port
}
