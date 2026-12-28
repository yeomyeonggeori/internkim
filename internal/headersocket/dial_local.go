//go:build !js

package headersocket

import (
	"context"
	"net/http"

	"github.com/coder/websocket"
)

func Dial(ctx context.Context, address string, header http.Header) (*websocket.Conn, error) {
	socket, _, errorValue := websocket.Dial(ctx, address, &websocket.DialOptions{HTTPHeader: header})
	return socket, errorValue
}
