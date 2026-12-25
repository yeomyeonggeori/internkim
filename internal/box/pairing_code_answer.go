package box

import (
	"encoding/json"
	"log"
	"net/http"
	"time"
)

const pairingCodePath = "/pairing-code"

type pairingCodeAnswer struct {
	PublicKey string    `json:"publicKey"`
	Code      string    `json:"code"`
	ExpiresAt time.Time `json:"expiresAt"`
}

func answerPairingCode(writer http.ResponseWriter, publicKey string, shown *PairingCode) {
	writer.Header().Set("Cache-Control", "no-store")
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
