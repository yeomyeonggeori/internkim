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
)

const devtoolsMessageLimit = 64 << 20

type devtoolsMessage struct {
	ID        int64           `json:"id,omitempty"`
	Method    string          `json:"method,omitempty"`
	Params    json.RawMessage `json:"params,omitempty"`
	Result    json.RawMessage `json:"result,omitempty"`
	Error     *devtoolsError  `json:"error,omitempty"`
	SessionID string          `json:"sessionId,omitempty"`
}

type devtoolsError struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
}

type devtoolsConnection struct {
	socket   *websocket.Conn
	mutex    sync.Mutex
	nextID   int64
	answers  map[int64]chan devtoolsMessage
	readDone chan struct{}
}

func dialDevtools(ctx context.Context, devtoolsURL string) (*devtoolsConnection, error) {
	socketURL, errorValue := devtoolsBrowserSocketURL(ctx, devtoolsURL)
	if errorValue != nil {
		return nil, errorValue
	}
	return dialDevtoolsSocket(ctx, socketURL)
}

func dialDevtoolsSocket(ctx context.Context, socketURL string) (*devtoolsConnection, error) {
	socket, _, errorValue := websocket.Dial(ctx, socketURL, nil)
	if errorValue != nil {
		return nil, fmt.Errorf("the device browser's DevTools socket could not be opened: %w", errorValue)
	}
	socket.SetReadLimit(devtoolsMessageLimit)
	connection := &devtoolsConnection{
		socket:   socket,
		answers:  map[int64]chan devtoolsMessage{},
		readDone: make(chan struct{}),
	}
	go connection.read()
	return connection, nil
}

func devtoolsBrowserSocketURL(ctx context.Context, devtoolsURL string) (string, error) {
	request, errorValue := http.NewRequestWithContext(ctx, http.MethodGet, strings.TrimRight(devtoolsURL, "/")+"/json/version", nil)
	if errorValue != nil {
		return "", errorValue
	}
	response, errorValue := deviceBrowserHTTPClient.Do(request)
	if errorValue != nil {
		return "", fmt.Errorf("the device browser's DevTools endpoint did not answer: %w", errorValue)
	}
	defer response.Body.Close()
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

// DevTools lists the page shown now first, in Chrome as in Moli 1.1.31.
func ReadShownPage(ctx context.Context, devtoolsURL string) (ShownPage, error) {
	request, errorValue := http.NewRequestWithContext(ctx, http.MethodGet, strings.TrimRight(devtoolsURL, "/")+"/json/list", nil)
	if errorValue != nil {
		return ShownPage{}, errorValue
	}
	response, errorValue := deviceBrowserHTTPClient.Do(request)
	if errorValue != nil {
		return ShownPage{}, fmt.Errorf("the device browser's page list did not answer: %w", errorValue)
	}
	defer response.Body.Close()
	var targets []devtoolsTarget
	if errorValue := json.NewDecoder(response.Body).Decode(&targets); errorValue != nil {
		return ShownPage{}, errors.New("the device browser listed its pages in a shape it never uses")
	}
	shown := slices.IndexFunc(targets, func(target devtoolsTarget) bool { return target.Type == "page" && target.SocketURL != "" })
	if shown < 0 {
		return ShownPage{}, errors.New("the device browser has no page")
	}
	return ShownPage{URL: targets[shown].URL, SocketURL: targets[shown].SocketURL}, nil
}

type devtoolsTarget struct {
	Type      string `json:"type"`
	URL       string `json:"url"`
	SocketURL string `json:"webSocketDebuggerUrl"`
}

func (connection *devtoolsConnection) read() {
	defer close(connection.readDone)
	for {
		_, document, errorValue := connection.socket.Read(context.Background())
		if errorValue != nil {
			connection.failWaitingCalls()
			return
		}
		var message devtoolsMessage
		if json.Unmarshal(document, &message) == nil && message.ID != 0 {
			connection.deliverAnswer(message)
		}
	}
}

func (connection *devtoolsConnection) deliverAnswer(message devtoolsMessage) {
	connection.mutex.Lock()
	answer, isWaiting := connection.answers[message.ID]
	delete(connection.answers, message.ID)
	connection.mutex.Unlock()
	if isWaiting {
		answer <- message
	}
}

func (connection *devtoolsConnection) failWaitingCalls() {
	connection.mutex.Lock()
	defer connection.mutex.Unlock()
	for identifier, answer := range connection.answers {
		answer <- devtoolsMessage{ID: identifier, Error: &devtoolsError{Message: "the DevTools connection closed"}}
		delete(connection.answers, identifier)
	}
}

func (connection *devtoolsConnection) call(ctx context.Context, sessionID string, method string, parameters any) (json.RawMessage, error) {
	encodedParameters, errorValue := json.Marshal(parameters)
	if errorValue != nil {
		return nil, errorValue
	}
	answer := make(chan devtoolsMessage, 1)
	connection.mutex.Lock()
	connection.nextID++
	identifier := connection.nextID
	connection.answers[identifier] = answer
	connection.mutex.Unlock()
	document, errorValue := json.Marshal(devtoolsMessage{ID: identifier, Method: method, Params: encodedParameters, SessionID: sessionID})
	if errorValue != nil {
		return nil, errorValue
	}
	if errorValue := connection.socket.Write(ctx, websocket.MessageText, document); errorValue != nil {
		return nil, fmt.Errorf("%s could not be sent to the device browser: %w", method, errorValue)
	}
	select {
	case message := <-answer:
		if message.Error != nil {
			return nil, fmt.Errorf("the device browser refused %s: %s", method, message.Error.Message)
		}
		return message.Result, nil
	case <-ctx.Done():
		return nil, ctx.Err()
	}
}

func (connection *devtoolsConnection) attachToAPage(ctx context.Context) (string, error) {
	targetID, errorValue := connection.aPage(ctx)
	if errorValue != nil {
		return "", errorValue
	}
	answer, errorValue := connection.call(ctx, "", "Target.attachToTarget", map[string]any{"targetId": targetID, "flatten": true})
	if errorValue != nil {
		return "", errorValue
	}
	var attached struct {
		SessionID string `json:"sessionId"`
	}
	if errorValue := json.Unmarshal(answer, &attached); errorValue != nil || attached.SessionID == "" {
		return "", errors.New("the device browser attached to its page without naming a session")
	}
	return attached.SessionID, nil
}

func (connection *devtoolsConnection) aPage(ctx context.Context) (string, error) {
	answer, errorValue := connection.call(ctx, "", "Target.getTargets", map[string]any{})
	if errorValue != nil {
		return "", errorValue
	}
	var targets struct {
		TargetInfos []struct {
			TargetID string `json:"targetId"`
			Type     string `json:"type"`
		} `json:"targetInfos"`
	}
	if errorValue := json.Unmarshal(answer, &targets); errorValue != nil {
		return "", errors.New("the device browser listed its pages in a shape it never uses")
	}
	for _, target := range targets.TargetInfos {
		if target.Type == "page" {
			return target.TargetID, nil
		}
	}
	return "", errors.New("the device browser has no page")
}

func (connection *devtoolsConnection) close() {
	_ = connection.socket.CloseNow()
	<-connection.readDone
}
