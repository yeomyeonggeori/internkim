//go:build js

package headersocket

import (
	"context"
	"errors"
	"net/http"

	"github.com/coder/websocket"
)

var errNoHeaders = errors.New("a socket opened from a Worker carries no headers")

func Dial(context.Context, string, http.Header) (*websocket.Conn, error) {
	return nil, errNoHeaders
}
