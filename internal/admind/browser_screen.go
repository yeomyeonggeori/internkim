package admind

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"strings"
)

const (
	browserScreenPath           = "/browser-screen/api/"
	capabilityBrowserScreenPath = "http://internkim/v1/browser-screen/"
	browserScreenCeiling        = 1 << 14
)

func (service *Service) handleBrowserScreen(responseWriter http.ResponseWriter, request *http.Request) {
	if request.Method != http.MethodPost {
		http.Error(responseWriter, "a browser is asked about with POST", http.StatusMethodNotAllowed)
		return
	}
	requesterEmail := assertedRequesterEmail(request)
	if requesterEmail == "" {
		http.Error(responseWriter, "a browser is shown over the socket the relay holds, to the person it names", http.StatusForbidden)
		return
	}
	asked := map[string]any{}
	if errorValue := decodeOptionalJSONBody(http.MaxBytesReader(responseWriter, request.Body, browserScreenCeiling), &asked); errorValue != nil {
		http.Error(responseWriter, errorValue.Error(), http.StatusBadRequest)
		return
	}
	asked["requesterEmail"] = requesterEmail
	document, errorValue := json.Marshal(asked)
	if errorValue != nil {
		http.Error(responseWriter, errorValue.Error(), http.StatusBadRequest)
		return
	}
	address := capabilityBrowserScreenPath + strings.TrimPrefix(request.URL.Path, browserScreenPath)
	asking, errorValue := http.NewRequestWithContext(request.Context(), http.MethodPost, address, bytes.NewReader(document))
	if errorValue != nil {
		http.Error(responseWriter, errorValue.Error(), http.StatusBadRequest)
		return
	}
	asking.Header.Set("Content-Type", "application/json")
	answered, errorValue := service.capabilitySocketClient().Do(asking)
	if errorValue != nil {
		http.Error(responseWriter, "the capability daemon did not answer about the browser: "+errorValue.Error(), http.StatusBadGateway)
		return
	}
	defer answered.Body.Close()
	responseWriter.Header().Set("Content-Type", answered.Header.Get("Content-Type"))
	responseWriter.WriteHeader(answered.StatusCode)
	_, _ = io.Copy(responseWriter, answered.Body)
}
