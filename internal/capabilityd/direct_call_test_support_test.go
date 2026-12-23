package capabilityd

import (
	"io"
	"net/http"
	"strings"
)

const directCallMadeByTheRequester = "call-test"

func answeringDirectCallRedemption(next http.RoundTripper) http.RoundTripper {
	return roundTripFunc(func(request *http.Request) (*http.Response, error) {
		if request.URL.Path != admindDirectCallRedemptionPath {
			return next.RoundTrip(request)
		}
		return &http.Response{StatusCode: http.StatusOK, Body: io.NopCloser(strings.NewReader(`{"orderedBy":"requester"}`)), Header: http.Header{"Content-Type": {"application/json"}}}, nil
	})
}
