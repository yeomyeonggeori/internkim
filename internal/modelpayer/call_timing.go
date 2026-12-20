package modelpayer

import (
	"crypto/tls"
	"log"
	"net/http"
	"net/http/httptrace"
	"time"
)

type callTiming struct {
	startedAt         time.Time
	connectionReused  bool
	connectionIdle    time.Duration
	connectStartedAt  time.Time
	connectDuration   time.Duration
	handshakeStarted  time.Time
	handshakeDuration time.Duration
	firstByteAt       time.Time
}

func tracedForTiming(request *http.Request) (*http.Request, *callTiming) {
	timing := &callTiming{startedAt: time.Now()}
	trace := &httptrace.ClientTrace{
		GotConn: func(connection httptrace.GotConnInfo) {
			timing.connectionReused, timing.connectionIdle = connection.Reused, connection.IdleTime
		},
		ConnectStart:         func(string, string) { timing.connectStartedAt = time.Now() },
		ConnectDone:          func(string, string, error) { timing.connectDuration = time.Since(timing.connectStartedAt) },
		TLSHandshakeStart:    func() { timing.handshakeStarted = time.Now() },
		TLSHandshakeDone:     func(tls.ConnectionState, error) { timing.handshakeDuration = time.Since(timing.handshakeStarted) },
		GotFirstResponseByte: func() { timing.firstByteAt = time.Now() },
	}
	return request.WithContext(httptrace.WithClientTrace(request.Context(), trace)), timing
}

func (timing *callTiming) log(path string, response *http.Response) {
	log.Printf("model_route.call_timing: path=%s status=%d reused=%v idle_ms=%d connect_ms=%d tls_ms=%d first_byte_ms=%d server_timing=%q",
		path,
		response.StatusCode,
		timing.connectionReused,
		timing.connectionIdle.Milliseconds(),
		timing.connectDuration.Milliseconds(),
		timing.handshakeDuration.Milliseconds(),
		timing.firstByteAt.Sub(timing.startedAt).Milliseconds(),
		response.Header.Get("Server-Timing"),
	)
}
