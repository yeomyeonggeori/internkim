package browserstation

import (
	"context"
	"encoding/json"
	"errors"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/commandline"
)

const pageWithAFrame = "- button \"Send\" [ref=e1]\n- Iframe [ref=e2]\n  - textbox \"Email\" [ref=e3]\n- link \"Help\" [ref=e4]"

func boxesOf(boxes map[string]string) func([]string) string {
	return func(command []string) string {
		if command[0] == "snapshot" {
			document, _ := json.Marshal(map[string]any{"success": true, "data": map[string]string{"snapshot": pageWithAFrame}})
			return string(document)
		}
		if command[0] == "get" && command[1] == "box" {
			return `{"success":true,"data":` + boxes[command[2]] + `}`
		}
		return succeeded
	}
}

func watchedStation(runner *recordedRunner) (Station, *[]shownStep) {
	station := stationOf(runner)
	shown := &[]shownStep{}
	station.Desk.letWatch(&watcher{tell: func(_ context.Context, message []byte) error {
		var told struct {
			Method string    `json:"method"`
			Params shownStep `json:"params"`
		}
		if errorValue := json.Unmarshal(message, &told); errorValue != nil || told.Method != shownStepMethod {
			return errors.New("the watcher was told something other than a step: " + string(message))
		}
		*shown = append(*shown, told.Params)
		return nil
	}})
	return station, shown
}

func TestAWatcherSeesWhereEachStepHappensBeforeAndAfterItRuns(t *testing.T) {
	runner := &recordedRunner{answer: boxesOf(map[string]string{"@e1": `{"x":10,"y":20,"width":80,"height":30}`, "@e2": `{"x":400,"y":100,"width":300,"height":200}`, "@e3": `{"x":20,"y":30,"width":100,"height":40}`})}
	station, shown := watchedStation(runner)

	station.Answer(context.Background(), Request{Kind: commandline.KindAct, Commands: [][]string{{"snapshot"}, {"click", "@e1"}, {"fill", "@e3", "sample"}, {"snapshot"}}})

	onTheButton, inTheFrame := &box{X: 10, Y: 20, Width: 80, Height: 30}, &box{X: 420, Y: 130, Width: 100, Height: 40}
	want := []shownStep{
		{Command: "snapshot"}, {Command: "snapshot", IsDone: true},
		{Command: "click", Box: onTheButton}, {Command: "click", Box: onTheButton, IsDone: true},
		{Command: "fill", Box: inTheFrame}, {Command: "fill", Box: inTheFrame, IsDone: true},
		{Command: "snapshot"}, {Command: "snapshot", IsDone: true},
	}
	if !reflect.DeepEqual(*shown, want) {
		document, _ := json.Marshal(*shown)
		t.Fatalf("the watcher saw %s", document)
	}
}

func TestAStepInsideAnEnteredFrameIsShownWhereThatFrameStands(t *testing.T) {
	runner := &recordedRunner{answer: boxesOf(map[string]string{"#sign-in": `{"x":300,"y":400,"width":460,"height":200}`, "@e1": `{"x":5,"y":22,"width":460,"height":56}`})}
	station, shown := watchedStation(runner)

	station.Answer(context.Background(), Request{Kind: commandline.KindAct, Commands: [][]string{{"frame", "#sign-in"}, {"click", "@e1"}, {"frame", "main"}, {"click", "@e1"}, {"snapshot"}}})

	inside, outside := (*shown)[2].Box, (*shown)[6].Box
	if inside == nil || *inside != (box{X: 305, Y: 422, Width: 460, Height: 56}) || outside == nil || outside.X != 5 {
		t.Fatalf("shown at %+v inside the frame and at %+v back on the page", inside, outside)
	}
}

func TestNothingIsMeasuredWhileNobodyWatches(t *testing.T) {
	runner := &recordedRunner{}

	stationOf(runner).Answer(context.Background(), Request{Kind: commandline.KindAct, Commands: [][]string{{"click", "@e1"}, {"snapshot"}}})

	for _, ran := range runner.ran {
		if strings.Join(ran[:2], " ") == "get box" {
			t.Fatalf("ran %v with nobody watching", runner.ran)
		}
	}
}

func TestABrowserTakenInTheMiddleOfACallRunsNoneOfTheRestAndHoldsUpNoLaterCall(t *testing.T) {
	runner := &recordedRunner{}
	station := stationOf(runner)
	runner.answer = func([]string) string {
		go station.Desk.handOver(context.Background())
		time.Sleep(20 * time.Millisecond)
		return succeeded
	}

	taken := station.Answer(context.Background(), Request{Kind: commandline.KindAct, Commands: [][]string{{"click", "@e1"}, {"click", "@e2"}}})
	runner.answer = nil
	later := station.Answer(context.Background(), Request{Kind: commandline.KindAct, Commands: [][]string{{"click", "@e3"}, {"snapshot"}}})

	if !errors.Is(taken.Run.Interruption, ErrInTheRequestersHands) || len(taken.Run.Steps) != 1 {
		t.Fatalf("answered %+v", taken.Run)
	}
	if later.Run.Interruption != nil || len(later.Run.Steps) != 2 {
		t.Fatalf("a call sent later answered %+v", later.Run)
	}
}

func TestTakingABrowserWaitsForTheCommandUnderWayButNotForever(t *testing.T) {
	desk := newDesk()
	endTurn, errorValue := desk.takeATurn(0)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	impatient, giveUp := context.WithTimeout(context.Background(), 30*time.Millisecond)
	defer giveUp()
	desk.handOver(impatient)

	handed := make(chan struct{})
	go func() {
		desk.handOver(context.Background())
		close(handed)
	}()
	select {
	case <-handed:
		t.Fatal("the browser was handed over in the middle of a command")
	case <-time.After(50 * time.Millisecond):
	}
	endTurn()
	<-handed
}
