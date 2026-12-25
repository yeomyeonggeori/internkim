package box

import (
	"net"
	"net/http"
	"strings"
)

func onlyForThisNetwork(handler http.Handler) http.Handler {
	return http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		if !namesThisNetwork(request.Host) {
			http.Error(writer, "ask this box by its .local name or its address", http.StatusMisdirectedRequest)
			return
		}
		handler.ServeHTTP(writer, request)
	})
}

func namesThisNetwork(hostHeader string) bool {
	host, _, errorValue := net.SplitHostPort(hostHeader)
	if errorValue != nil {
		host = hostHeader
	}
	return net.ParseIP(strings.Trim(host, "[]")) != nil || strings.HasSuffix(strings.ToLower(host), ".local")
}
