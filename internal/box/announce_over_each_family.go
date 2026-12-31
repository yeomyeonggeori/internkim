package box

import (
	"context"
	"errors"
	"log"
	"net"
	"net/http"
	"time"
)

const (
	overIPv6          = "tcp6"
	overIPv4          = "tcp4"
	familyDialTimeout = 5 * time.Second
)

func (daemon Daemon) announceOverEachFamily(ctx context.Context, identity Identity, page LocalPage) error {
	var failures []error
	hasAnnounced := false
	for _, family := range []string{overIPv6, overIPv4} {
		reaching := daemon
		reaching.Client = daemon.Client.over(family)
		errorValue := reaching.announce(ctx, identity, page)
		if errorValue == nil {
			hasAnnounced = true
			continue
		}
		failures = append(failures, errorValue)
	}
	if !hasAnnounced {
		return errors.Join(failures...)
	}
	for _, failure := range failures {
		if !isUnreachable(failure) {
			log.Printf("%v; this box announced itself over the other address family", failure)
		}
	}
	return nil
}

func (client Client) over(family string) Client {
	transport := http.DefaultTransport.(*http.Transport).Clone()
	dialer := &net.Dialer{Timeout: familyDialTimeout}
	transport.DialContext = func(ctx context.Context, _, address string) (net.Conn, error) {
		return dialer.DialContext(ctx, family, address)
	}
	transport.DisableKeepAlives = true
	client.HTTPClient = &http.Client{Timeout: client.httpClient().Timeout, Transport: transport}
	return client
}

func isUnreachable(errorValue error) bool {
	var operation *net.OpError
	return errors.As(errorValue, &operation) && operation.Op == "dial"
}
