package browserstation

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"sync"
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
	answering, abandon := context.WithCancel(ctx)
	answered := make(chan Answer)
	var underWay sync.WaitGroup
	defer func() {
		abandon()
		waitAtMost(longestAbandon, &underWay)
	}()
	for {
		select {
		case line := <-input.lines:
			underWay.Go(func() { handIn(answering, answered, answerTo(answering, line, stations)) })
		case answer := <-answered:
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

func handIn(ctx context.Context, answered chan<- Answer, answer Answer) {
	select {
	case answered <- answer:
	case <-ctx.Done():
	}
}

func waitAtMost(limit time.Duration, underWay *sync.WaitGroup) {
	finished := make(chan struct{})
	go func() {
		underWay.Wait()
		close(finished)
	}()
	select {
	case <-finished:
	case <-time.After(limit):
	}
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
