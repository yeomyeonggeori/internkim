package browser

import (
	"context"
	"encoding/json"
	"net"
	"net/http"
	"strings"
	"time"

	"github.com/coder/websocket"
	"github.com/yeomyeonggeori/internkim/internal/servicetoken"
)

const (
	devtoolsBrowserPath       = "/devtools/browser/"
	devtoolsPagePath          = "/devtools/page/"
	devtoolsGateBrowserName   = "moli"
	devtoolsGateHeaderTimeout = 10 * time.Second
)

type devtoolsGate struct {
	multiplexer *devtoolsMultiplexer
	token       string
	server      *http.Server
}

func serveDevtoolsGate(listener net.Listener, multiplexer *devtoolsMultiplexer, token string) *devtoolsGate {
	gate := &devtoolsGate{multiplexer: multiplexer, token: token}
	gate.server = &http.Server{Handler: gate, ReadHeaderTimeout: devtoolsGateHeaderTimeout}
	go func() { _ = gate.server.Serve(listener) }()
	return gate
}

func (gate *devtoolsGate) closeWhen(done <-chan struct{}) {
	<-done
	_ = gate.server.Close()
}

func (gate *devtoolsGate) ServeHTTP(writer http.ResponseWriter, request *http.Request) {
	if !servicetoken.CarriesBearer(request, gate.token) {
		writer.Header().Set("WWW-Authenticate", "Bearer")
		http.Error(writer, "the device browser answers only the bearer of its DevTools token", http.StatusUnauthorized)
		return
	}
	switch path := request.URL.Path; {
	case path == "/json/version":
		gate.answerVersion(writer, request)
	case path == "/json" || path == "/json/list":
		gate.answerList(writer, request)
	case strings.HasPrefix(path, devtoolsBrowserPath):
		gate.connectBrowser(writer, request)
	case strings.HasPrefix(path, devtoolsPagePath):
		gate.connectPage(writer, request, strings.TrimPrefix(path, devtoolsPagePath))
	default:
		http.NotFound(writer, request)
	}
}

func (gate *devtoolsGate) answerVersion(writer http.ResponseWriter, request *http.Request) {
	var version struct {
		ProtocolVersion string `json:"protocolVersion"`
		Product         string `json:"product"`
		Revision        string `json:"revision"`
		UserAgent       string `json:"userAgent"`
		JSVersion       string `json:"jsVersion"`
	}
	if !gate.ask(writer, request, "Browser.getVersion", &version) {
		return
	}
	writeJSON(writer, map[string]string{
		"Browser":              version.Product,
		"Protocol-Version":     version.ProtocolVersion,
		"User-Agent":           version.UserAgent,
		"V8-Version":           version.JSVersion,
		"WebKit-Version":       version.Revision,
		"webSocketDebuggerUrl": "ws://" + request.Host + devtoolsBrowserPath + devtoolsGateBrowserName,
	})
}

type listedTarget struct {
	ID          string `json:"id"`
	Type        string `json:"type"`
	Title       string `json:"title"`
	URL         string `json:"url"`
	Description string `json:"description"`
	SocketURL   string `json:"webSocketDebuggerUrl"`
}

func (gate *devtoolsGate) answerList(writer http.ResponseWriter, request *http.Request) {
	var targets struct {
		TargetInfos []struct {
			TargetID string `json:"targetId"`
			Type     string `json:"type"`
			Title    string `json:"title"`
			URL      string `json:"url"`
		} `json:"targetInfos"`
	}
	if !gate.ask(writer, request, "Target.getTargets", &targets) {
		return
	}
	listed := make([]listedTarget, 0, len(targets.TargetInfos))
	for _, target := range targets.TargetInfos {
		socketURL := "ws://" + request.Host + devtoolsPagePath + target.TargetID
		listed = append(listed, listedTarget{ID: target.TargetID, Type: target.Type, Title: target.Title, URL: target.URL, SocketURL: socketURL})
	}
	writeJSON(writer, listed)
}

func (gate *devtoolsGate) ask(writer http.ResponseWriter, request *http.Request, method string, answer any) bool {
	result, errorValue := gate.multiplexer.call(request.Context(), method, map[string]any{})
	if errorValue == nil {
		errorValue = json.Unmarshal(result, answer)
	}
	if errorValue != nil {
		http.Error(writer, method+" was not answered: "+errorValue.Error(), http.StatusBadGateway)
		return false
	}
	return true
}

func writeJSON(writer http.ResponseWriter, document any) {
	writer.Header().Set("Content-Type", "application/json; charset=UTF-8")
	_ = json.NewEncoder(writer).Encode(document)
}

func (gate *devtoolsGate) connectBrowser(writer http.ResponseWriter, request *http.Request) {
	client := newDevtoolsClient(false)
	if !gate.multiplexer.join(client) {
		http.Error(writer, errDevtoolsPipeClosed.Error(), http.StatusBadGateway)
		return
	}
	gate.carry(writer, request, client)
}

func (gate *devtoolsGate) connectPage(writer http.ResponseWriter, request *http.Request, targetID string) {
	client := newDevtoolsClient(true)
	if !gate.multiplexer.join(client) {
		http.Error(writer, errDevtoolsPipeClosed.Error(), http.StatusBadGateway)
		return
	}
	if errorValue := gate.multiplexer.attachPageSocket(request.Context(), client, targetID); errorValue != nil {
		gate.multiplexer.remove(client)
		http.Error(writer, "no page "+targetID+" to attach to: "+errorValue.Error(), http.StatusNotFound)
		return
	}
	gate.carry(writer, request, client)
}

func (gate *devtoolsGate) carry(writer http.ResponseWriter, request *http.Request, client *devtoolsClient) {
	defer gate.multiplexer.remove(client)
	socket, errorValue := websocket.Accept(writer, request, nil)
	if errorValue != nil {
		return
	}
	defer socket.CloseNow()
	socket.SetReadLimit(devtoolsMessageLimit)
	carrying, stop := context.WithCancel(context.Background())
	defer stop()
	go writeToClient(carrying, socket, client)
	for {
		_, document, errorValue := socket.Read(carrying)
		if errorValue != nil {
			return
		}
		gate.multiplexer.send(carrying, client, document)
	}
}

func writeToClient(ctx context.Context, socket *websocket.Conn, client *devtoolsClient) {
	for {
		select {
		case document := <-client.outgoing:
			if socket.Write(ctx, websocket.MessageText, document) != nil {
				_ = socket.CloseNow()
				return
			}
		case <-client.left:
			_ = socket.Close(websocket.StatusGoingAway, "the device browser let this connection go")
			return
		case <-ctx.Done():
			return
		}
	}
}
