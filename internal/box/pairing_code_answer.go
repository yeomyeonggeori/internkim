package box

import (
	"encoding/json"
	"log"
	"net"
	"net/http"
	"strings"
	"time"
)

const pairingCodePath = "/pairing-code"

type pairingCodeAnswer struct {
	PublicKey string    `json:"publicKey"`
	Code      string    `json:"code"`
	ExpiresAt time.Time `json:"expiresAt"`
}

func answerPairingCode(writer http.ResponseWriter, request *http.Request, publicKey string, shown *PairingCode) {
	writer.Header().Set("Cache-Control", "no-store")
	if !namesThisNetwork(request.Host) {
		http.Error(writer, "ask this box by its .local name or its address", http.StatusMisdirectedRequest)
		return
	}
	if shown == nil {
		http.Error(writer, "this box shows no code right now", http.StatusServiceUnavailable)
		return
	}
	writer.Header().Set("Content-Type", "application/json")
	answer := pairingCodeAnswer{PublicKey: publicKey, Code: shown.Code, ExpiresAt: shown.ExpiresAt}
	if errorValue := json.NewEncoder(writer).Encode(answer); errorValue != nil {
		log.Printf("the pairing code was not answered: %v", errorValue)
	}
}

func namesThisNetwork(hostHeader string) bool {
	host, _, errorValue := net.SplitHostPort(hostHeader)
	if errorValue != nil {
		host = hostHeader
	}
	return net.ParseIP(host) != nil || strings.HasSuffix(strings.ToLower(host), ".local")
}
