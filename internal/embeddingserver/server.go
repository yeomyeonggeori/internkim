package embeddingserver

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"sync/atomic"

	"github.com/yeomyeonggeori/internkim/internal/litertlm"
)

const largestRequestBytes = 8 << 20

// Server answers on loopback before its engine is open, so whoever asks early is
// told to come back. The engine is passed from request to request through turn:
// whoever holds it is the only one computing.
type Server struct {
	turn    chan Engine
	isReady atomic.Bool
	lost    chan error
}

func NewServer() *Server {
	return &Server{turn: make(chan Engine, 1), lost: make(chan error, 1)}
}

func (server *Server) Start(engine Engine) {
	server.turn <- engine
	server.isReady.Store(true)
}

// Lost yields once the engine no longer embeds even the trial text, which a new
// process recovers from and this one does not.
func (server *Server) Lost() <-chan error { return server.lost }

func (server *Server) Handler() http.Handler {
	routes := http.NewServeMux()
	routes.HandleFunc("GET /health", server.whenReady(func(response http.ResponseWriter, _ *http.Request) {
		writeJSON(response, http.StatusOK, map[string]string{"status": "ok"})
	}))
	routes.HandleFunc("POST /v1/embeddings", server.whenReady(server.answerEmbeddings))
	return routes
}

func (server *Server) whenReady(answer http.HandlerFunc) http.HandlerFunc {
	return func(response http.ResponseWriter, request *http.Request) {
		if !server.isReady.Load() {
			writeError(response, http.StatusServiceUnavailable, "the embedding model is still loading")
			return
		}
		answer(response, request)
	}
}

type embeddingsRequest struct {
	Model string     `json:"model"`
	Input inputTexts `json:"input"`
}

type inputTexts []string

func (texts *inputTexts) UnmarshalJSON(document []byte) error {
	var one string
	if json.Unmarshal(document, &one) == nil {
		*texts = inputTexts{one}
		return nil
	}
	var several []string
	if json.Unmarshal(document, &several) != nil {
		return errors.New("input is one text or a list of texts")
	}
	*texts = several
	return nil
}

type embeddingsResponse struct {
	Object string      `json:"object"`
	Model  string      `json:"model"`
	Data   []embedding `json:"data"`
}

type embedding struct {
	Object    string    `json:"object"`
	Index     int       `json:"index"`
	Embedding []float32 `json:"embedding"`
}

func (server *Server) answerEmbeddings(response http.ResponseWriter, request *http.Request) {
	asked := embeddingsRequest{}
	if errorValue := json.NewDecoder(http.MaxBytesReader(response, request.Body, largestRequestBytes)).Decode(&asked); errorValue != nil {
		writeError(response, http.StatusBadRequest, errorValue.Error())
		return
	}
	if len(asked.Input) == 0 {
		writeError(response, http.StatusBadRequest, "input names no text to embed")
		return
	}
	embeddings, errorValue := server.embedInTurn(request.Context(), asked.Input)
	if errorValue != nil {
		writeError(response, statusOf(errorValue), errorValue.Error())
		return
	}
	writeJSON(response, http.StatusOK, embeddingsResponse{Object: "list", Model: asked.Model, Data: embeddings})
}

func (server *Server) embedInTurn(ctx context.Context, texts []string) ([]embedding, error) {
	var engine Engine
	select {
	case engine = <-server.turn:
	case <-ctx.Done():
		return nil, ctx.Err()
	}
	defer func() { server.turn <- engine }()
	embeddings := make([]embedding, 0, len(texts))
	for index, text := range texts {
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		values, errorValue := engine.Embed(text)
		if errorValue != nil {
			server.noticeALostEngine(engine, errorValue)
			return nil, errorValue
		}
		embeddings = append(embeddings, embedding{Object: "embedding", Index: index, Embedding: values})
	}
	return embeddings, nil
}

func (server *Server) noticeALostEngine(engine Engine, failure error) {
	if errors.Is(failure, litertlm.ErrInputRefused) {
		return
	}
	if _, errorValue := engine.Embed(trialText); errorValue == nil {
		return
	}
	select {
	case server.lost <- failure:
	default:
	}
}

func statusOf(failure error) int {
	switch {
	case errors.Is(failure, litertlm.ErrInputRefused):
		return http.StatusBadRequest
	case errors.Is(failure, context.Canceled), errors.Is(failure, context.DeadlineExceeded):
		return http.StatusServiceUnavailable
	}
	return http.StatusInternalServerError
}

func writeError(response http.ResponseWriter, status int, message string) {
	writeJSON(response, status, map[string]any{"error": map[string]any{"code": status, "message": message}})
}

func writeJSON(response http.ResponseWriter, status int, document any) {
	response.Header().Set("Content-Type", "application/json")
	response.WriteHeader(status)
	json.NewEncoder(response).Encode(document)
}
