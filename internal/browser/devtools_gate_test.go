package browser

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"
)

const scriptedWait = 5 * time.Second

type scriptedBrowser struct {
	commands chan devtoolsFrame
	answers  io.Writer
}

func startScriptedGate(t *testing.T) (*scriptedBrowser, DeviceBrowser) {
	t.Helper()
	commandsReader, commandsWriter := io.Pipe()
	answersReader, answersWriter := io.Pipe()
	listener, errorValue := net.Listen("tcp", "127.0.0.1:0")
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	token := newDevtoolsToken()
	gate := serveDevtoolsGate(listener, newDevtoolsMultiplexer(newDevtoolsPipe(commandsWriter, answersReader), MoliBrowser), token)
	scripted := &scriptedBrowser{commands: make(chan devtoolsFrame, 64), answers: answersWriter}
	go scripted.readCommands(commandsReader)
	t.Cleanup(func() {
		_ = answersWriter.Close()
		_ = commandsReader.Close()
		_ = gate.server.Close()
	})
	return scripted, DeviceBrowser{DevtoolsURL: "http://" + listener.Addr().String(), Token: token}
}

func (scripted *scriptedBrowser) readCommands(commands io.Reader) {
	reader := bufio.NewReader(commands)
	for {
		document, errorValue := reader.ReadBytes(0)
		if errorValue != nil {
			return
		}
		var frame devtoolsFrame
		if json.Unmarshal(document[:len(document)-1], &frame) == nil {
			scripted.commands <- frame
		}
	}
}

func (scripted *scriptedBrowser) next(t *testing.T) devtoolsFrame {
	t.Helper()
	select {
	case frame := <-scripted.commands:
		return frame
	case <-time.After(scriptedWait):
		t.Fatal("nothing reached the browser's pipe")
		return devtoolsFrame{}
	}
}

func (scripted *scriptedBrowser) tell(t *testing.T, format string, values ...any) {
	t.Helper()
	if _, errorValue := scripted.answers.Write(append([]byte(fmt.Sprintf(format, values...)), 0)); errorValue != nil {
		t.Fatal(errorValue)
	}
}

func dialGate(t *testing.T, browser DeviceBrowser, path string) *websocket.Conn {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), scriptedWait)
	defer cancel()
	socket, _, errorValue := websocket.Dial(ctx, "ws"+strings.TrimPrefix(browser.DevtoolsURL, "http")+path, &websocket.DialOptions{HTTPHeader: browser.DevtoolsHeader()})
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	t.Cleanup(func() { _ = socket.CloseNow() })
	return socket
}

func say(t *testing.T, socket *websocket.Conn, document string) {
	t.Helper()
	if errorValue := socket.Write(context.Background(), websocket.MessageText, []byte(document)); errorValue != nil {
		t.Fatal(errorValue)
	}
}

func hear(t *testing.T, socket *websocket.Conn) devtoolsFrame {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), scriptedWait)
	defer cancel()
	_, document, errorValue := socket.Read(ctx)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	var frame devtoolsFrame
	if errorValue := json.Unmarshal(document, &frame); errorValue != nil {
		t.Fatal(errorValue)
	}
	return frame
}

func TestEachClientsCommandIDsStayItsOwnOnTheSharedPipe(t *testing.T) {
	scripted, browser := startScriptedGate(t)
	first, second := dialGate(t, browser, devtoolsBrowserPath+"moli"), dialGate(t, browser, devtoolsBrowserPath+"moli")

	say(t, first, `{"id":1,"method":"Browser.getVersion"}`)
	fromFirst := scripted.next(t)
	say(t, second, `{"id":1,"method":"Browser.getVersion"}`)
	fromSecond := scripted.next(t)
	scripted.tell(t, `{"id":%d,"result":{"product":"second"}}`, *fromSecond.ID)
	scripted.tell(t, `{"id":%d,"result":{"product":"first"}}`, *fromFirst.ID)

	if *fromFirst.ID == *fromSecond.ID {
		t.Fatalf("two clients' commands reached the pipe under one id %d", *fromFirst.ID)
	}
	for socket, product := range map[*websocket.Conn]string{first: "first", second: "second"} {
		if answer := hear(t, socket); *answer.ID != 1 || !strings.Contains(string(answer.Result), product) {
			t.Fatalf("the %s client heard %+v", product, answer)
		}
	}
}

func TestASessionsEventsReachOnlyTheClientWhoseAttachMadeIt(t *testing.T) {
	scripted, browser := startScriptedGate(t)
	owner, other := dialGate(t, browser, devtoolsBrowserPath+"moli"), dialGate(t, browser, devtoolsBrowserPath+"moli")
	say(t, owner, `{"id":7,"method":"Target.attachToTarget","params":{"targetId":"T1","flatten":true}}`)
	attach := scripted.next(t)
	scripted.tell(t, `{"method":"Target.attachedToTarget","params":{"sessionId":"S1","targetInfo":{"targetId":"T1","type":"page"},"waitingForDebugger":false}}`)
	scripted.tell(t, `{"id":%d,"result":{"sessionId":"S1"}}`, *attach.ID)
	if event, answer := hear(t, owner), hear(t, owner); event.Method != devtoolsAttachedEvent || *answer.ID != 7 {
		t.Fatalf("the attaching client heard %+v and %+v", event, answer)
	}

	say(t, other, `{"id":3,"method":"Runtime.evaluate","sessionId":"S1","params":{"expression":"document.cookie"}}`)
	if refused := hear(t, other); *refused.ID != 3 || len(refused.Error) == 0 {
		t.Fatalf("a client drove a session it did not make: %+v", refused)
	}
	scripted.tell(t, `{"method":"Page.loadEventFired","params":{"timestamp":1},"sessionId":"S1"}`)
	scripted.tell(t, `{"method":"Target.targetCreated","params":{"targetInfo":{"targetId":"T2","type":"page"}}}`)

	if heard := hear(t, other); heard.Method != "Target.targetCreated" {
		t.Fatalf("another client heard %+v from a session it does not own", heard)
	}
	if heard := hear(t, owner); heard.Method != "Page.loadEventFired" || heard.SessionID != "S1" {
		t.Fatalf("the owner heard %+v", heard)
	}
	say(t, owner, `{"id":8,"method":"Page.enable","sessionId":"S1"}`)
	if forwarded := scripted.next(t); forwarded.Method != "Page.enable" {
		t.Fatalf("the refused command reached the pipe before %+v", forwarded)
	}
}

func TestOneClientAtATimeHoldsBrowserLevelAutoAttach(t *testing.T) {
	scripted, browser := startScriptedGate(t)
	holder, other := dialGate(t, browser, devtoolsBrowserPath+"moli"), dialGate(t, browser, devtoolsBrowserPath+"moli")
	autoAttach := `{"id":%d,"method":"Target.setAutoAttach","params":{"autoAttach":true,"waitForDebuggerOnStart":false,"flatten":true}}`
	say(t, holder, fmt.Sprintf(autoAttach, 1))
	scripted.tell(t, `{"id":%d,"result":{}}`, *scripted.next(t).ID)
	hear(t, holder)

	say(t, other, fmt.Sprintf(autoAttach, 1))
	if refused := hear(t, other); len(refused.Error) == 0 {
		t.Fatalf("a second client took browser-level auto-attach: %+v", refused)
	}
	_ = holder.Close(websocket.StatusNormalClosure, "")
	if released := scripted.next(t); released.Method != devtoolsSetAutoAttach || wantsAutoAttach(released.Params) {
		t.Fatalf("the holder left without its auto-attach being turned off: %+v", released)
	}
	say(t, other, fmt.Sprintf(autoAttach, 2))
	if taken := scripted.next(t); taken.Method != devtoolsSetAutoAttach || !wantsAutoAttach(taken.Params) {
		t.Fatalf("auto-attach was not free once its holder left: %+v", taken)
	}
}

func TestAPageSocketAddsAndStripsItsOwnSession(t *testing.T) {
	scripted, browser := startScriptedGate(t)
	dialed := make(chan *websocket.Conn, 1)
	go func() { dialed <- dialGate(t, browser, devtoolsPagePath+"T1") }()
	attach := scripted.next(t)
	if attach.Method != devtoolsAttachToTarget || targetIDOf(attach.Params) != "T1" || !strings.Contains(string(attach.Params), `"flatten":true`) {
		t.Fatalf("a page socket attached with %+v", attach)
	}
	scripted.tell(t, `{"method":"Target.attachedToTarget","params":{"sessionId":"S9","targetInfo":{"targetId":"T1","type":"page"},"waitingForDebugger":false}}`)
	scripted.tell(t, `{"id":%d,"result":{"sessionId":"S9"}}`, *attach.ID)
	page := <-dialed

	say(t, page, `{"id":1,"method":"Runtime.evaluate","params":{"expression":"1+1"}}`)
	evaluate := scripted.next(t)
	scripted.tell(t, `{"method":"Runtime.consoleAPICalled","params":{"type":"log"},"sessionId":"S9"}`)
	scripted.tell(t, `{"id":%d,"result":{"result":{"type":"number","value":2}},"sessionId":"S9"}`, *evaluate.ID)

	if evaluate.SessionID != "S9" {
		t.Fatalf("the page's command reached the pipe as %+v", evaluate)
	}
	event, answer := hear(t, page), hear(t, page)
	if event.Method != "Runtime.consoleAPICalled" || event.SessionID != "" || *answer.ID != 1 || answer.SessionID != "" {
		t.Fatalf("the page socket heard %+v and %+v", event, answer)
	}
}

func TestTheJSONEndpointsAreMadeFromTheBrowsersOwnAnswers(t *testing.T) {
	scripted, browser := startScriptedGate(t)
	version := make(chan map[string]string, 1)
	go func() { version <- getGateJSON[map[string]string](t, browser, "/json/version") }()
	if asked := scripted.next(t); asked.Method != "Browser.getVersion" {
		t.Fatalf("/json/version asked %+v", asked)
	} else {
		scripted.tell(t, `{"id":%d,"result":{"protocolVersion":"1.3","product":"Moli/1.1.31","revision":"r","userAgent":"Moli","jsVersion":"j"}}`, *asked.ID)
	}
	host := strings.TrimPrefix(browser.DevtoolsURL, "http://")
	if answered := <-version; answered["Browser"] != "Moli/1.1.31" || answered["webSocketDebuggerUrl"] != "ws://"+host+devtoolsBrowserPath+devtoolsGateBrowserName {
		t.Fatalf("/json/version answered %v", answered)
	}

	listed := make(chan []listedTarget, 1)
	go func() { listed <- getGateJSON[[]listedTarget](t, browser, "/json/list") }()
	if asked := scripted.next(t); asked.Method != "Target.getTargets" {
		t.Fatalf("/json/list asked %+v", asked)
	} else {
		scripted.tell(t, `{"id":%d,"result":{"targetInfos":[{"targetId":"T1","type":"page","title":"Example","url":"https://example.com/"}]}}`, *asked.ID)
	}
	if targets := <-listed; len(targets) != 1 || targets[0].URL != "https://example.com/" || targets[0].SocketURL != "ws://"+host+devtoolsPagePath+"T1" {
		t.Fatalf("/json/list answered %+v", targets)
	}
}

func getGateJSON[Answer any](t *testing.T, browser DeviceBrowser, path string) Answer {
	var answer Answer
	request, errorValue := http.NewRequest(http.MethodGet, browser.DevtoolsURL+path, nil)
	if errorValue != nil {
		t.Error(errorValue)
		return answer
	}
	request.Header = browser.DevtoolsHeader()
	response, errorValue := http.DefaultClient.Do(request)
	if errorValue != nil {
		t.Error(errorValue)
		return answer
	}
	defer response.Body.Close()
	if errorValue := json.NewDecoder(response.Body).Decode(&answer); errorValue != nil {
		t.Error(errorValue)
	}
	return answer
}

func TestTheGateAnswersNothingAndPassesNothingOnWithoutItsToken(t *testing.T) {
	scripted, browser := startScriptedGate(t)
	for name, token := range map[string]string{"no token": "", "another browser's token": newDevtoolsToken()} {
		if status := devtoolsVersionStatus(browser.DevtoolsURL, token); status != http.StatusUnauthorized {
			t.Fatalf("with %s the gate answered %d", name, status)
		}
	}
	ctx, cancel := context.WithTimeout(context.Background(), scriptedWait)
	defer cancel()
	for _, path := range []string{devtoolsBrowserPath + "moli", devtoolsPagePath + "T1"} {
		_, response, errorValue := websocket.Dial(ctx, "ws"+strings.TrimPrefix(browser.DevtoolsURL, "http")+path, nil)
		if errorValue == nil || response == nil || response.StatusCode != http.StatusUnauthorized {
			t.Fatalf("a socket to %s opened without the token: %v", path, errorValue)
		}
	}
	select {
	case reached := <-scripted.commands:
		t.Fatalf("a request without the token reached the browser: %+v", reached)
	default:
	}
}
