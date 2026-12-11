package browserstation

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"time"
)

const (
	LongestAnswer   = 110 * time.Second
	LongestStop     = 20 * time.Second
	longestAbandon  = 3 * time.Second
	waitingRequests = 16
)

type Answerer interface {
	Answer(context.Context, Request) (Answer, error)
}

func Serve(ctx context.Context, requests io.Reader, answers io.Writer, stations Answerer) error {
	input := readInput(requests)
	encoder := json.NewEncoder(answers)
	for {
		select {
		case line := <-input.lines:
			answer, isAnswered := answerUnlessStopped(ctx, input, line, stations)
			if !isAnswered {
				return input.failure()
			}
			if errorValue := encoder.Encode(answer); errorValue != nil {
				return errorValue
			}
		case <-input.ended:
			return input.failure()
		case <-ctx.Done():
			return nil
		}
	}
}

func answerUnlessStopped(ctx context.Context, input *input, line []byte, stations Answerer) (Answer, bool) {
	answering, abandon := context.WithCancel(ctx)
	defer abandon()
	answered := make(chan Answer, 1)
	go func() { answered <- answerTo(answering, line, stations) }()
	select {
	case answer := <-answered:
		return answer, true
	case <-input.ended:
	case <-ctx.Done():
	}
	abandon()
	select {
	case <-answered:
	case <-time.After(longestAbandon):
	}
	return Answer{}, false
}

func answerTo(ctx context.Context, line []byte, stations Answerer) Answer {
	var request Request
	if errorValue := json.Unmarshal(line, &request); errorValue != nil {
		return Answer{Error: "the line is not a browser station request: " + errorValue.Error()}
	}
	answerContext, cancel := context.WithTimeout(ctx, LongestAnswer)
	defer cancel()
	answer, errorValue := stations.Answer(answerContext, request)
	if errorValue != nil {
		answer = Answer{Error: errorValue.Error()}
	}
	answer.RequestID = request.RequestID
	return answer
}

type input struct {
	lines  chan []byte
	ended  chan struct{}
	failed error
}

func readInput(requests io.Reader) *input {
	read := &input{lines: make(chan []byte, waitingRequests), ended: make(chan struct{})}
	go read.from(requests)
	return read
}

func (read *input) from(requests io.Reader) {
	defer close(read.ended)
	reader := bufio.NewReader(requests)
	for {
		line, errorValue := reader.ReadBytes('\n')
		if len(bytes.TrimSpace(line)) > 0 {
			read.lines <- line
		}
		if errorValue != nil {
			if !errors.Is(errorValue, io.EOF) {
				read.failed = errorValue
			}
			return
		}
	}
}

func (read *input) failure() error {
	select {
	case <-read.ended:
		return read.failed
	default:
		return nil
	}
}
