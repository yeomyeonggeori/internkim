package browserstation

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"io"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/browser"
	"github.com/yeomyeonggeori/internkim/internal/commandline"
)

type answeringByTheBook struct {
	asked []Request
}

func (stations *answeringByTheBook) Answer(_ context.Context, request Request) (Answer, error) {
	stations.asked = append(stations.asked, request)
	if request.Requester == "nobody@example.com" {
		return Answer{}, errors.New("every device browser is in use by someone else")
	}
	return heldAnswer(), nil
}

func heldAnswer() Answer {
	click, _ := commandline.NewCall(commandline.KindAct, Program, []string{"click", "@e2"})
	return Answer{
		Sent:     []browser.WithheldRequest{{Method: "POST", URL: "https://bank.example/first", ResourceType: "Document"}},
		Withheld: []browser.HeldRequest{{Request: browser.WithheldRequest{Method: "POST", URL: "https://bank.example/transfer", Headers: map[string]string{"content-type": "application/x-www-form-urlencoded"}, ResourceType: "Document"}, Body: "to=%EB%B0%95%EC%98%88%EC%8B%9C"}},
		Run:      commandline.Run{Steps: []commandline.Step{{Call: click, Answer: commandline.Answer{Output: succeeded}}}, Planned: 2, IsHeld: true},
	}
}

func TestEachRequestLineIsAnsweredByOneAnswerLineCarryingItsIdentifier(t *testing.T) {
	request := Request{RequestID: "request-1", Requester: "sample@example.com", Kind: commandline.KindAct, Commands: [][]string{{"click", "@e2"}, {"snapshot"}}, ResumeAt: 1, Resend: []browser.HeldRequest{{Request: browser.WithheldRequest{Method: "POST", URL: "https://bank.example/first"}, Body: "a=1"}}}
	written, _ := json.Marshal(request)
	lines := []string{string(written), "not json", `{"requestID":"request-3","requester":"nobody@example.com","kind":"read","commands":[["snapshot"]]}`}
	stations := &answeringByTheBook{}

	read := servedOverOpenInput(t, stations, lines)

	if len(stations.asked) != 2 || !reflect.DeepEqual(stations.asked[0], request) {
		t.Fatalf("the station was asked %+v", stations.asked)
	}
	expected := heldAnswer()
	expected.RequestID = "request-1"
	if len(read) != 3 || !reflect.DeepEqual(read[0], expected) {
		t.Fatalf("answered %+v", read)
	}
	if read[1].RequestID != "" || !strings.HasPrefix(read[1].Error, "the line is not a browser station request") {
		t.Fatalf("a line that is no request was answered %+v", read[1])
	}
	if read[2].RequestID != "request-3" || read[2].Error != "every device browser is in use by someone else" {
		t.Fatalf("a station that could not run was answered %+v", read[2])
	}
}

type answeringUntilAbandoned struct {
	started   chan struct{}
	abandoned chan error
}

func (stations *answeringUntilAbandoned) Answer(ctx context.Context, _ Request) (Answer, error) {
	close(stations.started)
	<-ctx.Done()
	stations.abandoned <- context.Cause(ctx)
	return Answer{}, ctx.Err()
}

func TestAStationWhoseInputEndsAbandonsTheRequestInHandAndAnswersNothingMore(t *testing.T) {
	stations := &answeringUntilAbandoned{started: make(chan struct{}), abandoned: make(chan error, 1)}
	requests, writer := io.Pipe()
	answers := &strings.Builder{}
	served := make(chan error, 1)
	go func() { served <- Serve(context.Background(), requests, answers, stations) }()

	_, _ = writer.Write([]byte(`{"requestID":"request-1","requester":"sample@example.com","kind":"act","commands":[["click","@e2"]]}` + "\n"))
	<-stations.started
	writer.Close()

	select {
	case errorValue := <-served:
		if errorValue != nil {
			t.Fatal(errorValue)
		}
	case <-time.After(longestAbandon):
		t.Fatal("the station kept serving after its input ended")
	}
	if cause := <-stations.abandoned; !errors.Is(cause, context.Canceled) {
		t.Fatalf("the request in hand ended with %v, wanted it abandoned", cause)
	}
	if answers.Len() != 0 {
		t.Fatalf("an abandoned request was answered %q", answers.String())
	}
}

func servedOverOpenInput(t *testing.T, stations Answerer, lines []string) []Answer {
	t.Helper()
	requests, writer := io.Pipe()
	answered, answers := io.Pipe()
	served := make(chan error, 1)
	go func() {
		served <- Serve(context.Background(), requests, answers, stations)
		answers.Close()
	}()
	go func() {
		for _, line := range lines {
			_, _ = writer.Write([]byte(line + "\n"))
		}
	}()
	read := []Answer{}
	scanner := bufio.NewScanner(answered)
	for len(read) < len(lines) && scanner.Scan() {
		read = append(read, answersIn(t, scanner.Text())...)
	}
	writer.Close()
	if errorValue := <-served; errorValue != nil {
		t.Fatal(errorValue)
	}
	return read
}

func answersIn(t *testing.T, written string) []Answer {
	t.Helper()
	answers := []Answer{}
	scanner := bufio.NewScanner(strings.NewReader(written))
	for scanner.Scan() {
		var answer Answer
		if errorValue := json.Unmarshal(scanner.Bytes(), &answer); errorValue != nil {
			t.Fatalf("an answer line is not an answer: %q (%v)", scanner.Text(), errorValue)
		}
		answers = append(answers, answer)
	}
	return answers
}
