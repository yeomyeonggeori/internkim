package main

import (
	"bufio"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"testing"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/browserstation"
	"github.com/yeomyeonggeori/internkim/internal/commandline"
	"github.com/yeomyeonggeori/internkim/pkg/capabilityprotocol"
)

const stationRequester = "sample@example.com"

type runningStation struct {
	command *exec.Cmd
	input   io.WriteCloser
	answers *bufio.Scanner
	logs    *strings.Builder
	exited  chan error
}

func TestTheStationRunsARequestersBrowserAndClosesItWhenItsInputEnds(t *testing.T) {
	moliPath, agentBrowserPath := os.Getenv("INTERNKIM_TEST_MOLI"), os.Getenv("INTERNKIM_AGENT_BROWSER_PATH")
	if moliPath == "" || agentBrowserPath == "" {
		t.Skip("INTERNKIM_TEST_MOLI and INTERNKIM_AGENT_BROWSER_PATH name the Moli and agent-browser the station runs")
	}
	home := shortHome(t)
	port := freeLocalPort(t)
	station := startStation(t, home, "--state-directory", filepath.Join(home, "browsers"), "--moli", moliPath, "--agent-browser", agentBrowserPath, "--first-port", strconv.Itoa(port))
	t.Cleanup(func() { closeAgentBrowserSession(home, agentBrowserPath) })

	answer := station.ask(t, browserstation.Request{RequestID: "request-1", Requester: stationRequester, Kind: commandline.KindAct, Commands: [][]string{
		{"open", "about:blank"},
		{"eval", "document.body.innerHTML = '<p id=\"greeting\">hello from the station</p>'; 'written'"},
		{"get", "text", "#greeting"},
	}})

	if answer.RequestID != "request-1" || answer.Error != "" || len(answer.Run.Steps) != 3 || !strings.Contains(answer.Run.Output(), "hello from the station") {
		t.Fatalf("answered %+v\n%s", answer, station.logs)
	}
	framed := station.ask(t, browserstation.Request{RequestID: "request-2", Requester: stationRequester, Kind: commandline.KindAct, Commands: [][]string{
		{"eval", "document.body.innerHTML = '<iframe id=\"sign-in\" role=\"none\" width=\"300\" height=\"100\" srcdoc=\"<label>Email <input></label>\"></iframe>'; 'written'"},
		{"wait", "500"},
		{"snapshot"},
		{"frame", "#sign-in"},
		{"snapshot"},
	}})
	if steps := framed.Run.Steps; len(steps) != 5 || !strings.Contains(steps[2].Note, `["frame","#sign-in"]`) || !strings.Contains(steps[4].Answer.Output, "Email") || !strings.Contains(steps[4].Note, `["frame", "main"]`) {
		t.Fatalf("the sign-in frame was read as %s\n%s", framed.Run.Output(), station.logs)
	}
	if status := devtoolsStatusWithoutToken(port); status != http.StatusUnauthorized {
		t.Fatalf("the browser on port %d answered a caller without its token with %d while the station runs", port, status)
	}
	sessionProcess := agentBrowserSessionProcess(t, home)
	station.input.Close()
	select {
	case errorValue := <-station.exited:
		station.exited <- errorValue
		if errorValue != nil {
			t.Fatalf("the station ended with %v\n%s", errorValue, station.logs)
		}
	case <-time.After(30 * time.Second):
		t.Fatalf("the station did not end when its input did\n%s", station.logs)
	}
	if status := devtoolsStatusWithoutToken(port); status != 0 {
		t.Fatalf("the browser on port %d outlived the station, answering %d", port, status)
	}
	if sessionProcess.Signal(syscall.Signal(0)) == nil {
		t.Fatalf("agent-browser's session %d outlived the station", sessionProcess.Pid)
	}
}

func agentBrowserSessionProcess(t *testing.T, home string) *os.Process {
	t.Helper()
	written, errorValue := os.ReadFile(filepath.Join(home, stationSession()+".pid"))
	if errorValue != nil {
		t.Fatalf("agent-browser keeps no session for the requester: %v", errorValue)
	}
	pid, errorValue := strconv.Atoi(strings.TrimSpace(string(written)))
	if errorValue != nil {
		t.Fatalf("agent-browser's session pid reads %q", written)
	}
	process, _ := os.FindProcess(pid)
	return process
}

func stationSession() string {
	digest := sha256.Sum256([]byte(stationRequester))
	return "internkim-device-" + hex.EncodeToString(digest[:8])
}

func startStation(t *testing.T, home string, arguments ...string) *runningStation {
	t.Helper()
	program := filepath.Join(t.TempDir(), "internkim-browser-station")
	if built, errorValue := exec.Command("go", "build", "-o", program, ".").CombinedOutput(); errorValue != nil {
		t.Fatalf("the station did not build: %v\n%s", errorValue, built)
	}
	command := exec.Command(program, arguments...)
	command.Env = append(os.Environ(), "AGENT_BROWSER_SOCKET_DIR="+home)
	input, _ := command.StdinPipe()
	output, _ := command.StdoutPipe()
	logs := &strings.Builder{}
	command.Stderr = logs
	if errorValue := command.Start(); errorValue != nil {
		t.Fatal(errorValue)
	}
	station := &runningStation{command: command, input: input, answers: bufio.NewScanner(output), logs: logs, exited: make(chan error, 1)}
	station.answers.Buffer(make([]byte, 0, 1<<20), 64<<20)
	go func() { station.exited <- command.Wait() }()
	t.Cleanup(station.stop)
	return station
}

func (station *runningStation) stop() {
	station.input.Close()
	select {
	case <-station.exited:
	case <-time.After(30 * time.Second):
		_ = station.command.Process.Kill()
	}
}

func (station *runningStation) ask(t *testing.T, request browserstation.Request) browserstation.Answer {
	t.Helper()
	line, _ := json.Marshal(request)
	if _, errorValue := station.input.Write(append(line, '\n')); errorValue != nil {
		t.Fatal(errorValue)
	}
	if !station.answers.Scan() {
		t.Fatalf("the station answered nothing: %v\n%s", station.answers.Err(), station.logs)
	}
	var answer browserstation.Answer
	if errorValue := json.Unmarshal(station.answers.Bytes(), &answer); errorValue != nil {
		t.Fatalf("the station answered %q: %v", station.answers.Text(), errorValue)
	}
	return answer
}

func shortHome(t *testing.T) string {
	t.Helper()
	home, errorValue := os.MkdirTemp("/tmp", "station-")
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	t.Cleanup(func() { _ = os.RemoveAll(home) })
	return home
}

func devtoolsStatusWithoutToken(port int) int {
	client := http.Client{Timeout: 2 * time.Second}
	response, errorValue := client.Get(fmt.Sprintf("http://127.0.0.1:%d/json/version", port))
	if errorValue != nil {
		return 0
	}
	response.Body.Close()
	return response.StatusCode
}

func freeLocalPort(t *testing.T) int {
	listener, errorValue := net.Listen("tcp", "127.0.0.1:0")
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	defer listener.Close()
	return listener.Addr().(*net.TCPAddr).Port
}

func closeAgentBrowserSession(home string, agentBrowserPath string) {
	command := exec.Command(agentBrowserPath, "--session", stationSession(), "close")
	command.Env = append(os.Environ(), "AGENT_BROWSER_SOCKET_DIR="+home)
	_ = command.Run()
}

const pageThatTakesFiles = `
document.body.innerHTML = '<input id="shown" type="file"><input id="hidden" type="file" style="display:none"><button id="opener">Image</button><button id="asks">Delete</button><ul id="got"></ul>';
const take = where => async event => { for (const file of event.target.files) document.getElementById('got').append(where + ' ' + file.name + ' ' + await file.text() + ';'); };
document.getElementById('shown').onchange = take('shown');
document.getElementById('hidden').onchange = take('hidden');
document.getElementById('opener').onclick = () => { const made = document.createElement('input'); made.type = 'file'; made.onchange = take('made'); made.click(); };
document.getElementById('asks').onclick = () => { document.getElementById('got').append('confirmed ' + confirm('Really?') + ';'); };
'written'`

func TestTheStationPutsFilesInAPageWithoutAFileChooserEverShowing(t *testing.T) {
	agentBrowserPath := os.Getenv("INTERNKIM_AGENT_BROWSER_PATH")
	for setting, options := range map[string]func(executable string) []string{
		"INTERNKIM_TEST_MOLI":   func(moli string) []string { return []string{"--moli", moli} },
		"INTERNKIM_TEST_CHROME": func(chrome string) []string { return []string{"--moli", "unused", "--chrome", chrome} },
	} {
		t.Run(setting, func(t *testing.T) {
			executable := os.Getenv(setting)
			if executable == "" || agentBrowserPath == "" {
				t.Skipf("%s and INTERNKIM_AGENT_BROWSER_PATH name the browser and agent-browser the station runs", setting)
			}
			store := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, _ *http.Request) { _, _ = writer.Write([]byte("carried")) }))
			defer store.Close()
			home := shortHome(t)
			local := filepath.Join(home, "local.txt")
			if errorValue := os.WriteFile(local, []byte("local"), 0o600); errorValue != nil {
				t.Fatal(errorValue)
			}
			station := startStation(t, home, append([]string{"--state-directory", filepath.Join(home, "browsers"), "--agent-browser", agentBrowserPath, "--first-port", strconv.Itoa(freeLocalPort(t))}, options(executable)...)...)
			t.Cleanup(func() { closeAgentBrowserSession(home, agentBrowserPath) })

			answer := station.ask(t, browserstation.Request{RequestID: "request-1", Requester: stationRequester, Kind: commandline.KindAct,
				Files: []capabilityprotocol.OpenedFile{{Path: "/workspace/carried.txt", Filename: "carried.txt", Address: store.URL}},
				Commands: [][]string{
					{"open", "about:blank"},
					{"eval", pageThatTakesFiles},
					{"upload", "#shown", local},
					{"upload", "#hidden", "carried.txt"},
					{"upload", "#opener", local},
					{"wait", "500"},
					{"get", "text", "#got"},
				}})

			got := answer.Run.Output()
			for _, taken := range []string{"shown local.txt local;", "hidden carried.txt carried;", "made local.txt local;"} {
				if !strings.Contains(got, taken) {
					t.Errorf("the page did not take %q:\n%s\n%s", taken, got, station.logs)
				}
			}

			clicked := station.ask(t, browserstation.Request{RequestID: "request-2", Requester: stationRequester, Kind: commandline.KindAct, Commands: [][]string{{"click", "#opener"}}})
			if !strings.Contains(clicked.Run.Output(), "opened its file chooser") {
				t.Errorf("a click that opened a file chooser answered:\n%s\n%s", clicked.Run.Output(), station.logs)
			}

			station.ask(t, browserstation.Request{RequestID: "request-3", Requester: stationRequester, Kind: commandline.KindAct, Commands: [][]string{{"click", "#asks"}}})
			confirmed := station.ask(t, browserstation.Request{RequestID: "request-4", Requester: stationRequester, Kind: commandline.KindAct, Commands: [][]string{{"dialog", "accept"}, {"get", "text", "#got"}}})
			if !strings.Contains(confirmed.Run.Output(), "confirmed true;") {
				t.Errorf("a page that asked for confirmation answered:\n%s\n%s", confirmed.Run.Output(), station.logs)
			}
		})
	}
}

func TestTheStationRunsARequestersChromeOutOfTheWayAndHandsItsWindowOver(t *testing.T) {
	chromePath, agentBrowserPath := os.Getenv("INTERNKIM_TEST_CHROME"), os.Getenv("INTERNKIM_AGENT_BROWSER_PATH")
	if chromePath == "" || agentBrowserPath == "" {
		t.Skip("INTERNKIM_TEST_CHROME and INTERNKIM_AGENT_BROWSER_PATH name the Chrome and agent-browser the station runs")
	}
	home := shortHome(t)
	station := startStation(t, home, "--state-directory", filepath.Join(home, "browsers"), "--moli", "unused", "--chrome", chromePath, "--agent-browser", agentBrowserPath, "--first-port", strconv.Itoa(freeLocalPort(t)))
	t.Cleanup(func() { closeAgentBrowserSession(home, agentBrowserPath) })

	worked := station.ask(t, browserstation.Request{RequestID: "request-1", Requester: stationRequester, Kind: commandline.KindAct, Commands: [][]string{
		{"open", "data:text/html,<title>sign in</title><p id=greeting>hello from chrome</p>"},
		{"get", "text", "#greeting"},
	}})
	handed := station.ask(t, browserstation.Request{RequestID: "request-2", Requester: stationRequester, Kind: browserstation.KindHandOver, HeldUntil: time.Now().Add(time.Minute)})
	taken := station.ask(t, browserstation.Request{RequestID: "request-3", Requester: stationRequester, Kind: browserstation.KindTakeBack})

	if worked.Error != "" || !strings.Contains(worked.Run.Output(), "hello from chrome") {
		t.Fatalf("the agent's commands answered %+v\n%s", worked, station.logs)
	}
	if handed.Error != "" || handed.Page == nil || !handed.Page.Windowed || handed.Page.ProcessID <= 0 || !strings.HasPrefix(handed.Page.URL, "data:text/html") {
		t.Fatalf("handing over answered %+v\n%s", handed, station.logs)
	}
	if taken.Error != "" || taken.Page == nil || taken.Page.URL != handed.Page.URL {
		t.Fatalf("taking back answered %+v\n%s", taken, station.logs)
	}
}

const pageThatCountsClicks = `<!doctype html><title>counts clicks</title><button id="counted">Next</button><p id="count">0</p>
<script>document.getElementById('counted').onclick = () => { document.getElementById('count').textContent = Number(document.getElementById('count').textContent) + 1; };</script>`

func TestAClickReachesAPageOpenedInTheRequestersMinimizedChrome(t *testing.T) {
	chromePath, agentBrowserPath := os.Getenv("INTERNKIM_TEST_CHROME"), os.Getenv("INTERNKIM_AGENT_BROWSER_PATH")
	if chromePath == "" || agentBrowserPath == "" {
		t.Skip("INTERNKIM_TEST_CHROME and INTERNKIM_AGENT_BROWSER_PATH name the Chrome and agent-browser the station runs")
	}
	site := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, _ *http.Request) {
		writer.Header().Set("Content-Type", "text/html")
		_, _ = writer.Write([]byte(pageThatCountsClicks))
	}))
	defer site.Close()
	home := shortHome(t)
	station := startStation(t, home, "--state-directory", filepath.Join(home, "browsers"), "--moli", "unused", "--chrome", chromePath, "--agent-browser", agentBrowserPath, "--first-port", strconv.Itoa(freeLocalPort(t)))
	t.Cleanup(func() { closeAgentBrowserSession(home, agentBrowserPath) })

	for _, visit := range []string{"first", "second"} {
		station.ask(t, browserstation.Request{RequestID: visit, Requester: stationRequester, Kind: commandline.KindAct, Commands: [][]string{{"open", site.URL + "/" + visit}, {"click", "#counted"}}})
		read := station.ask(t, browserstation.Request{RequestID: visit + "-read", Requester: stationRequester, Kind: commandline.KindAct, Commands: [][]string{{"click", "#counted"}, {"get", "text", "#count"}}})

		if steps := read.Run.Steps; len(steps) != 2 || !strings.Contains(steps[1].Answer.Output, `"text":"2"`) {
			t.Errorf("the %s page counted other than two clicks:\n%s\n%s", visit, read.Run.Output(), station.logs)
		}
	}
}
