package wordsserver

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/litertlm"
)

type heldModel struct {
	isPresent bool
	fetches   int
}

func (model *heldModel) Path() (string, bool) { return "/models/words", model.isPresent }
func (model *heldModel) Fetch()               { model.fetches++ }

type scriptedEngine struct {
	complete func(Request) (Completion, error)
	running  atomic.Int32
	overlap  atomic.Bool
	closed   atomic.Int32
}

func (engine *scriptedEngine) Complete(request Request) (Completion, error) {
	if engine.running.Add(1) > 1 {
		engine.overlap.Store(true)
	}
	defer engine.running.Add(-1)
	return engine.complete(request)
}

func (engine *scriptedEngine) Close() { engine.closed.Add(1) }

func echo(request Request) (Completion, error) {
	return Completion{Text: request.Messages[len(request.Messages)-1].Content, FinishReason: "stop"}, nil
}

func serverOver(engine *scriptedEngine) (*Server, *atomic.Int32) {
	opened := &atomic.Int32{}
	return NewServer(&heldModel{isPresent: true}, func(string) (Engine, error) {
		opened.Add(1)
		return engine, nil
	}, func() error { return nil }), opened
}

func ask(server *Server, body string) *httptest.ResponseRecorder {
	recorder := httptest.NewRecorder()
	server.Handler().ServeHTTP(recorder, httptest.NewRequest(http.MethodPost, "/v1/chat/completions", strings.NewReader(body)))
	return recorder
}

const hello = `{"model":"m","messages":[{"role":"user","content":"안녕"}]}`

func TestAnAnswerComesBackAsAChatCompletion(t *testing.T) {
	server, _ := serverOver(&scriptedEngine{complete: echo})

	answered := struct {
		Model   string
		Choices []struct {
			Message      Message
			FinishReason string `json:"finish_reason"`
		}
	}{}
	if errorValue := json.Unmarshal(ask(server, hello).Body.Bytes(), &answered); errorValue != nil {
		t.Fatal(errorValue)
	}

	if answered.Model != "m" || len(answered.Choices) != 1 || answered.Choices[0].Message != (Message{Role: "assistant", Content: "안녕"}) || answered.Choices[0].FinishReason != "stop" {
		t.Fatalf("answered %+v", answered)
	}
}

func TestTheSchemaAndTheLongestAnswerReachTheEngine(t *testing.T) {
	seen := Request{}
	server, _ := serverOver(&scriptedEngine{complete: func(request Request) (Completion, error) {
		seen = request
		return Completion{Text: "{}"}, nil
	}})

	ask(server, `{"messages":[{"role":"system","content":"s"},{"role":"user","content":"u"}],"max_tokens":90,"response_format":{"type":"json_schema","json_schema":{"schema":{"type":"object"}}}}`)

	if seen.Schema != `{"type":"object"}` || seen.LongestTokens != 90 || len(seen.Messages) != 2 {
		t.Fatalf("the engine was given %+v", seen)
	}
}

func TestWhatTheModelCannotDoIsRefusedAsABadRequest(t *testing.T) {
	server, opened := serverOver(&scriptedEngine{complete: echo})
	for name, body := range map[string]string{
		"tools":                      `{"messages":[{"role":"user","content":"u"}],"tools":[{"type":"function"}]}`,
		"no message":                 `{"messages":[]}`,
		"an answer already in place": `{"messages":[{"role":"assistant","content":"a"}]}`,
		"not JSON":                   `hello`,
	} {
		if code := ask(server, body).Code; code != http.StatusBadRequest {
			t.Errorf("%s: answered %d", name, code)
		}
	}
	if opened.Load() != 0 {
		t.Error("the model was loaded for a request it refuses")
	}
}

func TestTheFirstQuestionStartsTheDownloadAndIsNotKeptWaiting(t *testing.T) {
	model := &heldModel{}
	server := NewServer(model, nil, nil)

	if code := ask(server, hello).Code; code != http.StatusServiceUnavailable || model.fetches != 1 {
		t.Fatalf("answered %d after %d fetches", code, model.fetches)
	}
}

func TestQuestionsAreAnsweredOneAtATimeByOneLoadedModel(t *testing.T) {
	engine := &scriptedEngine{complete: func(request Request) (Completion, error) {
		time.Sleep(2 * time.Millisecond)
		return echo(request)
	}}
	server, opened := serverOver(engine)
	people := sync.WaitGroup{}
	for number := range 8 {
		people.Go(func() {
			text := fmt.Sprintf("question %d", number)
			if answered := ask(server, `{"messages":[{"role":"user","content":"`+text+`"}]}`); !strings.Contains(answered.Body.String(), text) {
				t.Errorf("%s was answered %s", text, answered.Body)
			}
		})
	}
	people.Wait()
	if engine.overlap.Load() || opened.Load() != 1 {
		t.Fatalf("two questions ran at once: %v, and the model was loaded %d times", engine.overlap.Load(), opened.Load())
	}
}

func reasonToStartOver(server *Server, patience time.Duration) string {
	select {
	case reason := <-server.Spent():
		return reason
	case <-time.After(patience):
		return ""
	}
}

func TestTheProcessIsSpentOnceNobodyAsksAndTakesNoMoreQuestions(t *testing.T) {
	server, opened := serverOver(&scriptedEngine{complete: echo})
	server.IdleAfter = 10 * time.Millisecond

	ask(server, hello)

	if reasonToStartOver(server, 5*time.Second) == "" {
		t.Fatal("the model stayed in memory")
	}
	if code := ask(server, hello).Code; code != http.StatusServiceUnavailable || opened.Load() != 1 {
		t.Fatalf("answered %d after loading %d times", code, opened.Load())
	}
}

func TestAQuestionKeepsTheProcessFromBeingSpent(t *testing.T) {
	server, _ := serverOver(&scriptedEngine{complete: echo})
	server.IdleAfter = 200 * time.Millisecond

	for range 5 {
		ask(server, hello)
		if reason := reasonToStartOver(server, 60*time.Millisecond); reason != "" {
			t.Fatalf("started over between two questions: %s", reason)
		}
	}
}

func TestALostEngineSpendsTheProcessAndARefusedQuestionDoesNot(t *testing.T) {
	for name, scene := range map[string]struct {
		failure error
		code    int
		isSpent bool
	}{
		"the GPU was lost":         {errors.New("device lost"), http.StatusInternalServerError, true},
		"the question is too long": {fmt.Errorf("%w: too long", litertlm.ErrInputRefused), http.StatusBadRequest, false},
	} {
		engine := &scriptedEngine{complete: func(Request) (Completion, error) { return Completion{}, scene.failure }}
		server, _ := serverOver(engine)
		code := ask(server, hello).Code
		if isSpent := reasonToStartOver(server, 20*time.Millisecond) != ""; code != scene.code || isSpent != scene.isSpent {
			t.Errorf("%s: answered %d and spent %v", name, code, isSpent)
		}
	}
}

func TestAModelTheComputerHasNoRoomForIsNotLoaded(t *testing.T) {
	server, opened := serverOver(&scriptedEngine{complete: echo})
	server.HasRoom = func() error { return ErrNoRoom }

	if code := ask(server, hello).Code; code != http.StatusServiceUnavailable || opened.Load() != 0 {
		t.Fatalf("answered %d after loading %d times", code, opened.Load())
	}
}
