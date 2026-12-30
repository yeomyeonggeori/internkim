package browser

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"sync"

	"github.com/coder/websocket"
	"github.com/yeomyeonggeori/internkim/internal/headersocket"
)

const devtoolsMessageLimit = 64 << 20

type devtoolsFrame struct {
	ID        *int64          `json:"id,omitempty"`
	Method    string          `json:"method,omitempty"`
	Params    json.RawMessage `json:"params,omitempty"`
	Result    json.RawMessage `json:"result,omitempty"`
	Error     json.RawMessage `json:"error,omitempty"`
	SessionID string          `json:"sessionId,omitempty"`
}

type devtoolsError struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
}

func encodedDevtoolsError(message string) json.RawMessage {
	encoded, _ := json.Marshal(devtoolsError{Code: devtoolsServerErrorCode, Message: message})
	return encoded
}

func devtoolsErrorMessageOf(encoded json.RawMessage) string {
	var refusal devtoolsError
	if json.Unmarshal(encoded, &refusal) != nil || refusal.Message == "" {
		return string(encoded)
	}
	return refusal.Message
}

type devtoolsConnection struct {
	socket   *websocket.Conn
	mutex    sync.Mutex
	nextID   int64
	answers  map[int64]chan devtoolsFrame
	hear     func(event devtoolsFrame)
	readDone chan struct{}
}

func dialDevtools(ctx context.Context, browser DeviceBrowser) (*devtoolsConnection, error) {
	return dialDevtoolsHearing(ctx, browser, func(devtoolsFrame) {})
}

func dialDevtoolsHearing(ctx context.Context, browser DeviceBrowser, hear func(event devtoolsFrame)) (*devtoolsConnection, error) {
	socketURL, errorValue := devtoolsBrowserSocketURL(ctx, browser)
	if errorValue != nil {
		return nil, errorValue
	}
	socket, errorValue := headersocket.Dial(ctx, socketURL, browser.DevtoolsHeader())
	if errorValue != nil {
		return nil, fmt.Errorf("the device browser's DevTools socket could not be opened: %w", errorValue)
	}
	socket.SetReadLimit(devtoolsMessageLimit)
	connection := &devtoolsConnection{
		socket:   socket,
		answers:  map[int64]chan devtoolsFrame{},
		hear:     hear,
		readDone: make(chan struct{}),
	}
	go connection.read()
	return connection, nil
}

func (browser DeviceBrowser) DevtoolsHeader() http.Header {
	return http.Header{"Authorization": {devtoolsAuthorizationOf(browser.Token)}}
}

func devtoolsAuthorizationOf(token string) string {
	return "Bearer " + token
}

func devtoolsBrowserSocketURL(ctx context.Context, browser DeviceBrowser) (string, error) {
	request, errorValue := http.NewRequestWithContext(ctx, http.MethodGet, strings.TrimRight(browser.DevtoolsURL, "/")+"/json/version", nil)
	if errorValue != nil {
		return "", errorValue
	}
	request.Header = browser.DevtoolsHeader()
	response, errorValue := deviceBrowserHTTPClient.Do(request)
	if errorValue != nil {
		return "", fmt.Errorf("the device browser's DevTools endpoint did not answer: %w", errorValue)
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return "", fmt.Errorf("the device browser's DevTools endpoint answered %s", response.Status)
	}
	var version struct {
		WebSocketDebuggerURL string `json:"webSocketDebuggerUrl"`
	}
	if errorValue := json.NewDecoder(response.Body).Decode(&version); errorValue != nil || version.WebSocketDebuggerURL == "" {
		return "", errors.New("the device browser's DevTools endpoint named no browser socket")
	}
	return version.WebSocketDebuggerURL, nil
}

type ShownPage struct {
	URL       string
	SocketURL string
}

// A document's visibilityState is "visible" only while its browser shows it (HTML Standard, "Page visibility").
func ReadShownPage(ctx context.Context, browser DeviceBrowser) (ShownPage, error) {
	connection, errorValue := dialDevtools(ctx, browser)
	if errorValue != nil {
		return ShownPage{}, errorValue
	}
	defer connection.close()
	pages, errorValue := connection.pages(ctx)
	if errorValue != nil {
		return ShownPage{}, errorValue
	}
	for _, page := range pages {
		isShown, errorValue := connection.isShown(ctx, page.TargetID)
		if errorValue != nil {
			return ShownPage{}, errorValue
		}
		if isShown {
			return ShownPage{URL: page.URL, SocketURL: pageSocketURL(browser, page.TargetID)}, nil
		}
	}
	return ShownPage{}, errors.New("the device browser shows no page")
}

func pageSocketURL(browser DeviceBrowser, targetID string) string {
	return "ws" + strings.TrimPrefix(strings.TrimRight(browser.DevtoolsURL, "/"), "http") + devtoolsPagePath + targetID
}

func (connection *devtoolsConnection) read() {
	defer close(connection.readDone)
	for {
		_, document, errorValue := connection.socket.Read(context.Background())
		if errorValue != nil {
			connection.failWaitingCalls()
			return
		}
		var frame devtoolsFrame
		if json.Unmarshal(document, &frame) != nil {
			continue
		}
		if frame.ID == nil {
			connection.hear(frame)
			continue
		}
		connection.deliverAnswer(frame)
	}
}

func (connection *devtoolsConnection) deliverAnswer(frame devtoolsFrame) {
	connection.mutex.Lock()
	answer, isWaiting := connection.answers[*frame.ID]
	delete(connection.answers, *frame.ID)
	connection.mutex.Unlock()
	if isWaiting {
		answer <- frame
	}
}

func (connection *devtoolsConnection) failWaitingCalls() {
	connection.mutex.Lock()
	defer connection.mutex.Unlock()
	for identifier, answer := range connection.answers {
		answer <- devtoolsFrame{Error: encodedDevtoolsError("the DevTools connection closed")}
		delete(connection.answers, identifier)
	}
}

type devtoolsCall struct {
	method string
	answer chan devtoolsFrame
}

func (connection *devtoolsConnection) call(ctx context.Context, sessionID string, method string, parameters any) (json.RawMessage, error) {
	sent, errorValue := connection.send(ctx, sessionID, method, parameters)
	if errorValue != nil {
		return nil, errorValue
	}
	return sent.result(ctx)
}

func (connection *devtoolsConnection) send(ctx context.Context, sessionID string, method string, parameters any) (devtoolsCall, error) {
	encodedParameters, errorValue := json.Marshal(parameters)
	if errorValue != nil {
		return devtoolsCall{}, errorValue
	}
	answer := make(chan devtoolsFrame, 1)
	connection.mutex.Lock()
	connection.nextID++
	identifier := connection.nextID
	connection.answers[identifier] = answer
	connection.mutex.Unlock()
	document, errorValue := json.Marshal(devtoolsFrame{ID: &identifier, Method: method, Params: encodedParameters, SessionID: sessionID})
	if errorValue != nil {
		return devtoolsCall{}, errorValue
	}
	if errorValue := connection.socket.Write(ctx, websocket.MessageText, document); errorValue != nil {
		return devtoolsCall{}, fmt.Errorf("%s could not be sent to the device browser: %w", method, errorValue)
	}
	return devtoolsCall{method: method, answer: answer}, nil
}

func (sent devtoolsCall) result(ctx context.Context) (json.RawMessage, error) {
	select {
	case frame := <-sent.answer:
		if len(frame.Error) > 0 {
			return nil, fmt.Errorf("the device browser refused %s: %s", sent.method, devtoolsErrorMessageOf(frame.Error))
		}
		return frame.Result, nil
	case <-ctx.Done():
		return nil, ctx.Err()
	}
}

func (connection *devtoolsConnection) attachToAPage(ctx context.Context) (string, error) {
	pages, errorValue := connection.pages(ctx)
	if errorValue != nil {
		return "", errorValue
	}
	if len(pages) == 0 {
		return "", errors.New("the device browser has no page")
	}
	return connection.attach(ctx, pages[0].TargetID)
}

func (connection *devtoolsConnection) attach(ctx context.Context, targetID string) (string, error) {
	answer, errorValue := connection.call(ctx, "", "Target.attachToTarget", map[string]any{"targetId": targetID, "flatten": true})
	if errorValue != nil {
		return "", errorValue
	}
	if sessionID := sessionIDOf(answer); sessionID != "" {
		return sessionID, nil
	}
	return "", errors.New("the device browser attached to its page without naming a session")
}

func (connection *devtoolsConnection) isShown(ctx context.Context, targetID string) (bool, error) {
	sessionID, errorValue := connection.attach(ctx, targetID)
	if errorValue != nil {
		return false, errorValue
	}
	answer, errorValue := connection.call(ctx, sessionID, "Runtime.evaluate", map[string]any{"expression": "document.visibilityState", "returnByValue": true})
	if errorValue != nil {
		return false, errorValue
	}
	var evaluated struct {
		Result struct {
			Value string `json:"value"`
		} `json:"result"`
	}
	if errorValue := json.Unmarshal(answer, &evaluated); errorValue != nil {
		return false, errors.New("the device browser answered a page's visibility in a shape it never uses")
	}
	return evaluated.Result.Value == "visible", nil
}

type devtoolsPage struct {
	TargetID string `json:"targetId"`
	Type     string `json:"type"`
	URL      string `json:"url"`
}

func (connection *devtoolsConnection) pages(ctx context.Context) ([]devtoolsPage, error) {
	return pagesThrough(ctx, connection)
}

func pagesThrough(ctx context.Context, caller browserLevelCaller) ([]devtoolsPage, error) {
	answer, errorValue := caller.browserCall(ctx, "Target.getTargets", map[string]any{})
	if errorValue != nil {
		return nil, errorValue
	}
	var targets struct {
		TargetInfos []devtoolsPage `json:"targetInfos"`
	}
	if errorValue := json.Unmarshal(answer, &targets); errorValue != nil {
		return nil, errors.New("the device browser listed its pages in a shape it never uses")
	}
	return slices.DeleteFunc(targets.TargetInfos, func(target devtoolsPage) bool { return target.Type != "page" }), nil
}

func (connection *devtoolsConnection) close() {
	_ = connection.socket.CloseNow()
	<-connection.readDone
}
