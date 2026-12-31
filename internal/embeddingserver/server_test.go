package embeddingserver

import (
	"context"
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

type scriptedEngine struct {
	answer  func(text string) ([]float32, error)
	running atomic.Int32
	overlap atomic.Bool
}

func (engine *scriptedEngine) Embed(text string) ([]float32, error) {
	if engine.running.Add(1) > 1 {
		engine.overlap.Store(true)
	}
	defer engine.running.Add(-1)
	return engine.answer(text)
}

func (engine *scriptedEngine) Close() {}

func lengthAsVector(text string) ([]float32, error) {
	return []float32{float32(len(text)), 0.5}, nil
}

func ask(server *Server, body string) *httptest.ResponseRecorder {
	recorder := httptest.NewRecorder()
	server.Handler().ServeHTTP(recorder, httptest.NewRequest(http.MethodPost, "/v1/embeddings", strings.NewReader(body)))
	return recorder
}

func startedServer(answer func(string) ([]float32, error)) (*Server, *scriptedEngine) {
	engine := &scriptedEngine{answer: answer}
	server := NewServer()
	server.Start(engine)
	return server, engine
}

func TestTheServerAsksToBeCalledAgainUntilItsEngineIsOpen(t *testing.T) {
	server := NewServer()
	healthOf := func() int {
		recorder := httptest.NewRecorder()
		server.Handler().ServeHTTP(recorder, httptest.NewRequest(http.MethodGet, "/health", nil))
		return recorder.Code
	}
	if healthOf() != http.StatusServiceUnavailable || ask(server, `{"input":"a"}`).Code != http.StatusServiceUnavailable {
		t.Fatal("a server with no engine did not answer 503")
	}

	server.Start(&scriptedEngine{answer: lengthAsVector})

	if healthOf() != http.StatusOK {
		t.Fatal("a server with an engine is not healthy")
	}
}

func TestOneTextAndAListOfTextsAreEmbeddedInOrder(t *testing.T) {
	server, _ := startedServer(lengthAsVector)
	for body, wanted := range map[string][]float32{
		`{"model":"m","input":"four"}`:           {4},
		`{"model":"m","input":["a","bb","ccc"]}`: {1, 2, 3},
	} {
		recorder := ask(server, body)
		answered := embeddingsResponse{}
		if errorValue := json.Unmarshal(recorder.Body.Bytes(), &answered); errorValue != nil || recorder.Code != http.StatusOK {
			t.Fatalf("%s: %d %s", body, recorder.Code, recorder.Body)
		}
		if answered.Model != "m" || len(answered.Data) != len(wanted) {
			t.Fatalf("%s: %+v", body, answered)
		}
		for index, length := range wanted {
			if answered.Data[index].Index != index || answered.Data[index].Embedding[0] != length {
				t.Errorf("%s: the embedding at %d is %+v", body, index, answered.Data[index])
			}
		}
	}
}

func TestARequestThatNamesNoTextIsRefusedWithoutTheEngine(t *testing.T) {
	server, _ := startedServer(func(string) ([]float32, error) {
		t.Error("the engine was asked")
		return nil, nil
	})
	for _, body := range []string{`{}`, `{"input":[]}`, `{"input":3}`, `{"input":[1,2]}`, `not json`} {
		if recorder := ask(server, body); recorder.Code != http.StatusBadRequest {
			t.Errorf("%s answered %d", body, recorder.Code)
		}
	}
}

func TestTheEngineEmbedsOneTextAtATime(t *testing.T) {
	server, engine := startedServer(func(text string) ([]float32, error) {
		time.Sleep(time.Millisecond)
		return lengthAsVector(text)
	})
	var asking sync.WaitGroup
	for range 8 {
		asking.Go(func() { ask(server, `{"input":["a","b"]}`) })
	}
	asking.Wait()
	if engine.overlap.Load() {
		t.Fatal("two texts were embedded at once")
	}
}

func TestACallerWhoLeavesTheQueueCostsTheEngineNothing(t *testing.T) {
	var embedded atomic.Int32
	hold, holding := make(chan struct{}), make(chan struct{})
	server, _ := startedServer(func(text string) ([]float32, error) {
		if embedded.Add(1) == 1 {
			close(holding)
			<-hold
		}
		return lengthAsVector(text)
	})
	first := make(chan struct{})
	go func() { ask(server, `{"input":"first"}`); close(first) }()
	<-holding

	leaving, leave := context.WithCancel(context.Background())
	leave()
	recorder := httptest.NewRecorder()
	server.Handler().ServeHTTP(recorder, httptest.NewRequest(http.MethodPost, "/v1/embeddings", strings.NewReader(`{"input":"second"}`)).WithContext(leaving))
	close(hold)
	<-first

	if recorder.Code != http.StatusServiceUnavailable || embedded.Load() != 1 {
		t.Fatalf("the caller who left was answered %d and the engine embedded %d texts", recorder.Code, embedded.Load())
	}
}

func TestTheServerIsLostOnlyWhenTheEngineEmbedsNothingAnyMore(t *testing.T) {
	broken := errors.New("device lost")
	for name, scenario := range map[string]struct {
		answer func(string) ([]float32, error)
		status int
		isLost bool
	}{
		"a refused text": {
			answer: func(string) ([]float32, error) { return nil, fmt.Errorf("%w: too odd", litertlm.ErrInputRefused) },
			status: http.StatusBadRequest,
		},
		"one text the engine fails on": {
			answer: func(text string) ([]float32, error) {
				if text == trialText {
					return lengthAsVector(text)
				}
				return nil, broken
			},
			status: http.StatusInternalServerError,
		},
		"an engine that fails on everything": {
			answer: func(string) ([]float32, error) { return nil, broken },
			status: http.StatusInternalServerError,
			isLost: true,
		},
	} {
		server, _ := startedServer(scenario.answer)

		if recorder := ask(server, `{"input":"a"}`); recorder.Code != scenario.status {
			t.Errorf("%s answered %d", name, recorder.Code)
		}

		select {
		case <-server.Lost():
			if !scenario.isLost {
				t.Errorf("%s ended the server", name)
			}
		default:
			if scenario.isLost {
				t.Errorf("%s left the server running", name)
			}
		}
	}
}
