package wordsserver

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/litertlm"
)

const (
	largestRequestBytes = 1 << 20
	longestAnswerTokens = 1024
	defaultIdleAfter    = 10 * time.Minute
)

var errStartingOver = errors.New("the server is starting over")

type ModelFile interface {
	Path() (string, bool)
	Fetch()
}

type Server struct {
	Model     ModelFile
	Open      func(modelPath string) (Engine, error)
	HasRoom   func() error
	IdleAfter time.Duration
	turn      chan *slot
	spent     chan string
}

type slot struct {
	engine  Engine
	idle    *time.Timer
	usedAt  time.Time
	isSpent bool
}

func NewServer(model ModelFile, open func(modelPath string) (Engine, error), hasRoom func() error) *Server {
	server := &Server{Model: model, Open: open, HasRoom: hasRoom, IdleAfter: defaultIdleAfter, turn: make(chan *slot, 1), spent: make(chan string, 1)}
	server.turn <- &slot{}
	return server
}

// Spent yields why this process should end and a new one take its place.
// LiteRT-LM 0.21.0 kept about 330 MB each time its engine was deleted, so only
// the end of the process gives a loaded model's memory back.
func (server *Server) Spent() <-chan string { return server.spent }

func (server *Server) Handler() http.Handler {
	routes := http.NewServeMux()
	routes.HandleFunc("GET /health", func(response http.ResponseWriter, _ *http.Request) {
		writeJSON(response, http.StatusOK, map[string]string{"status": "ok"})
	})
	routes.HandleFunc("POST /v1/chat/completions", server.answer)
	return routes
}

type chatRequest struct {
	Model          string            `json:"model"`
	Messages       []Message         `json:"messages"`
	Tools          []json.RawMessage `json:"tools"`
	MaxTokens      int               `json:"max_tokens"`
	ResponseFormat struct {
		JSONSchema struct {
			Schema json.RawMessage `json:"schema"`
		} `json:"json_schema"`
	} `json:"response_format"`
}

func (asked chatRequest) refusal() string {
	switch {
	case len(asked.Tools) > 0:
		return "this model calls no tools; ask for a schema with response_format"
	case len(asked.Messages) == 0 || asked.Messages[len(asked.Messages)-1].Role != "user":
		return "the last message must be a user's"
	}
	return ""
}

func (asked chatRequest) completionRequest() Request {
	longest := asked.MaxTokens
	if longest <= 0 || longest > longestAnswerTokens {
		longest = longestAnswerTokens
	}
	return Request{Messages: asked.Messages, Schema: string(asked.ResponseFormat.JSONSchema.Schema), LongestTokens: longest}
}

func (server *Server) answer(response http.ResponseWriter, request *http.Request) {
	asked := chatRequest{}
	if errorValue := json.NewDecoder(http.MaxBytesReader(response, request.Body, largestRequestBytes)).Decode(&asked); errorValue != nil {
		writeError(response, http.StatusBadRequest, errorValue.Error())
		return
	}
	if refusal := asked.refusal(); refusal != "" {
		writeError(response, http.StatusBadRequest, refusal)
		return
	}
	modelPath, isPresent := server.Model.Path()
	if !isPresent {
		server.Model.Fetch()
		writeError(response, http.StatusServiceUnavailable, "the model is being downloaded")
		return
	}
	completion, errorValue := server.completeInTurn(request.Context(), modelPath, asked.completionRequest())
	if errorValue != nil {
		writeError(response, statusOf(errorValue), errorValue.Error())
		return
	}
	writeJSON(response, http.StatusOK, map[string]any{
		"object": "chat.completion",
		"model":  asked.Model,
		"choices": []map[string]any{{
			"index":         0,
			"message":       Message{Role: "assistant", Content: completion.Text},
			"finish_reason": completion.FinishReason,
		}},
	})
}

func (server *Server) completeInTurn(ctx context.Context, modelPath string, request Request) (Completion, error) {
	var held *slot
	select {
	case held = <-server.turn:
	case <-ctx.Done():
		return Completion{}, ctx.Err()
	}
	defer func() { server.turn <- held }()
	if ctx.Err() != nil {
		return Completion{}, ctx.Err()
	}
	if held.isSpent {
		return Completion{}, errStartingOver
	}
	if errorValue := server.load(held, modelPath); errorValue != nil {
		return Completion{}, errorValue
	}
	completion, errorValue := held.engine.Complete(request)
	if errorValue != nil && !errors.Is(errorValue, litertlm.ErrInputRefused) {
		server.retire(held, "the engine failed: "+errorValue.Error())
		return Completion{}, errorValue
	}
	server.retireOnceIdle(held)
	return completion, errorValue
}

func (server *Server) load(held *slot, modelPath string) error {
	if held.engine != nil {
		return nil
	}
	if errorValue := server.HasRoom(); errorValue != nil {
		return errorValue
	}
	engine, errorValue := server.Open(modelPath)
	if errorValue != nil {
		return errorValue
	}
	held.engine = engine
	return nil
}

func (server *Server) retire(held *slot, reason string) {
	held.isSpent = true
	server.spent <- reason
}

func (server *Server) retireOnceIdle(held *slot) {
	held.usedAt = time.Now()
	if held.idle != nil {
		held.idle.Stop()
	}
	held.idle = time.AfterFunc(server.IdleAfter, func() {
		idle := <-server.turn
		defer func() { server.turn <- idle }()
		if !idle.isSpent && time.Since(idle.usedAt) >= server.IdleAfter {
			server.retire(idle, "nobody asked for "+server.IdleAfter.String())
		}
	})
}

func statusOf(failure error) int {
	switch {
	case errors.Is(failure, litertlm.ErrInputRefused):
		return http.StatusBadRequest
	case errors.Is(failure, ErrNoRoom), errors.Is(failure, errStartingOver), errors.Is(failure, context.Canceled), errors.Is(failure, context.DeadlineExceeded):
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
