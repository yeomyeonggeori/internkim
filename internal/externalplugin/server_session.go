package externalplugin

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

const (
	maximumServerAnswerBytes = 8 << 20
	initializeMethod         = "initialize"
)

var ErrUnauthorized = errors.New("the server answers only to a signed-in caller (401)")

type ServerAccess struct {
	URL         string
	AccessToken string
	Language    string
}

func connect(ctx context.Context, httpClient *http.Client, access ServerAccess) (*mcp.ClientSession, error) {
	client := mcp.NewClient(&mcp.Implementation{Name: "internkim", Version: "1"}, &mcp.ClientOptions{
		Capabilities:   &mcp.ClientCapabilities{Elicitation: &mcp.ElicitationCapabilities{Form: &mcp.FormElicitationCapabilities{}}},
		MultiRoundTrip: &mcp.MultiRoundTripOptions{Disabled: true},
	})
	client.AddSendingMiddleware(promisingNoAnswersInsideASession)
	session, errorValue := client.Connect(ctx, &mcp.StreamableClientTransport{
		Endpoint:             access.URL,
		HTTPClient:           &http.Client{Transport: accessTransport{base: httpClient, access: access}},
		MaxRetries:           -1,
		DisableStandaloneSSE: true,
	}, nil)
	if errorValue != nil {
		return nil, fmt.Errorf("%s: %w", access.URL, errorValue)
	}
	return session, nil
}

func promisingNoAnswersInsideASession(next mcp.MethodHandler) mcp.MethodHandler {
	return func(ctx context.Context, method string, request mcp.Request) (mcp.Result, error) {
		if parameters, isHandshake := request.GetParams().(*mcp.InitializeParams); isHandshake && method == initializeMethod {
			parameters.Capabilities.Elicitation = nil
		}
		return next(ctx, method, request)
	}
}

type accessTransport struct {
	base   *http.Client
	access ServerAccess
}

func (transport accessTransport) RoundTrip(request *http.Request) (*http.Response, error) {
	carried := request.Clone(request.Context())
	if transport.access.AccessToken != "" {
		carried.Header.Set("Authorization", "Bearer "+transport.access.AccessToken)
	}
	if transport.access.Language != "" {
		carried.Header.Set("Accept-Language", transport.access.Language)
	}
	response, errorValue := transport.base.Do(carried)
	if errorValue != nil {
		return nil, errorValue
	}
	if response.StatusCode == http.StatusUnauthorized {
		response.Body.Close()
		return nil, ErrUnauthorized
	}
	response.Body = limitedBody{Reader: io.LimitReader(response.Body, maximumServerAnswerBytes), Closer: response.Body}
	return response, nil
}

type limitedBody struct {
	io.Reader
	io.Closer
}
