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

const LongestAnswer = 110 * time.Second

type Answerer interface {
	Answer(context.Context, Request) (Answer, error)
}

func Serve(ctx context.Context, requests io.Reader, answers io.Writer, stations Answerer) error {
	reader := bufio.NewReader(requests)
	encoder := json.NewEncoder(answers)
	for {
		line, readError := reader.ReadBytes('\n')
		if len(bytes.TrimSpace(line)) > 0 {
			if errorValue := encoder.Encode(answerTo(ctx, line, stations)); errorValue != nil {
				return errorValue
			}
		}
		if errors.Is(readError, io.EOF) {
			return nil
		}
		if readError != nil {
			return readError
		}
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
