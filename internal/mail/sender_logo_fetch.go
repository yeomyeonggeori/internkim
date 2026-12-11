package mail

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/netip"
	"syscall"
)

type httpsLogoFetcher struct {
	client *http.Client
}

func newHTTPSLogoFetcher() httpsLogoFetcher {
	dialer := &net.Dialer{Timeout: senderLogoFetchTimeout, Control: refusePrivateAddress}
	return httpsLogoFetcher{client: &http.Client{
		Timeout:       senderLogoFetchTimeout,
		Transport:     &http.Transport{DialContext: dialer.DialContext, TLSHandshakeTimeout: senderLogoFetchTimeout},
		CheckRedirect: refuseRedirectOffHTTPS,
	}}
}

func (fetcher httpsLogoFetcher) FetchLogo(ctx context.Context, logoURL string) ([]byte, error) {
	request, errorValue := http.NewRequestWithContext(ctx, http.MethodGet, logoURL, nil)
	if errorValue != nil {
		return nil, errorValue
	}
	response, errorValue := fetcher.client.Do(request)
	if errorValue != nil {
		return nil, errorValue
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("sender logo at %s answered %d", logoURL, response.StatusCode)
	}
	return io.ReadAll(io.LimitReader(response.Body, maximumSenderLogoBytes+1))
}

func refuseRedirectOffHTTPS(request *http.Request, _ []*http.Request) error {
	if request.URL.Scheme != "https" {
		return fmt.Errorf("sender logo redirected to %s, which is not https", request.URL.Redacted())
	}
	return nil
}

func refusePrivateAddress(_ string, address string, _ syscall.RawConn) error {
	addressPort, errorValue := netip.ParseAddrPort(address)
	if errorValue != nil {
		return errorValue
	}
	hostAddress := addressPort.Addr().Unmap()
	if !hostAddress.IsGlobalUnicast() || hostAddress.IsPrivate() {
		return errors.New("sender logo host resolves to a non-public address " + hostAddress.String())
	}
	return nil
}
