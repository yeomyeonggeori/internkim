package browserstation

import (
	"context"
	"encoding/json"
	"log"
	"regexp"
	"strings"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/browser"
	"github.com/yeomyeonggeori/internkim/internal/commandline"
)

const (
	shownStepMethod  = "Internkim.step"
	longestStepShown = 2 * time.Second
	longestMeasuring = time.Second
)

type box struct {
	X      float64 `json:"x"`
	Y      float64 `json:"y"`
	Width  float64 `json:"width"`
	Height float64 `json:"height"`
}

type shownStep struct {
	Command string `json:"command"`
	Box     *box   `json:"box,omitempty"`
	IsDone  bool   `json:"isDone"`
}

type frameCorners struct {
	current     *box
	frameOfRefs map[string]string
}

var placeOfTheTarget = map[string]int{
	"click": 1, "dblclick": 1, "type": 1, "fill": 1, "hover": 1, "focus": 1, "check": 1, "uncheck": 1, "select": 1, "drag": 1, "scrollintoview": 1, "upload": 1,
	"get": 2, "is": 2,
}

var leavesTheFrame = map[string]bool{"open": true, "back": true, "forward": true, "reload": true, "tab": true, "close": true}

func targetOf(call commandline.Call) string {
	if len(call.Line) == 0 {
		return ""
	}
	if call.Line[0] == "snapshot" {
		return wordAfter(call.Line, "-s", "--selector")
	}
	place, hasTarget := placeOfTheTarget[call.Line[0]]
	if !hasTarget || place >= len(call.Line) || strings.HasPrefix(call.Line[place], "-") {
		return ""
	}
	return call.Line[place]
}

func wordAfter(line []string, options ...string) string {
	for index, word := range line[:len(line)-1] {
		for _, option := range options {
			if word == option {
				return line[index+1]
			}
		}
	}
	return ""
}

func (station Station) showTheStep(ctx context.Context, call commandline.Call, isDone bool) {
	watching := station.Desk.watching()
	if len(watching) == 0 || len(call.Line) == 0 {
		return
	}
	message, errorValue := json.Marshal(map[string]any{
		"method": shownStepMethod,
		"params": shownStep{Command: call.Line[0], Box: station.boxWithin(ctx, targetOf(call)), IsDone: isDone},
	})
	if errorValue != nil {
		return
	}
	showing, stopShowing := context.WithTimeout(ctx, longestStepShown)
	defer stopShowing()
	for _, watcher := range watching {
		if errorValue := watcher.tell(showing, message); errorValue != nil {
			log.Printf("tool.browser.step_not_shown: %v", errorValue)
		}
	}
}

func (station Station) boxWithin(ctx context.Context, target string) *box {
	measuring, stopMeasuring := context.WithTimeout(ctx, longestMeasuring)
	defer stopMeasuring()
	return station.boxOf(measuring, target)
}

func (station Station) boxOf(ctx context.Context, target string) *box {
	if target == "" {
		return nil
	}
	corner := station.cornerOfTheFrameAround(ctx, target)
	measured := station.measured(ctx, target)
	if corner == nil || measured == nil || measured.Width <= 0 || measured.Height <= 0 {
		return nil
	}
	return &box{X: corner.X + measured.X, Y: corner.Y + measured.Y, Width: measured.Width, Height: measured.Height}
}

func (station Station) measured(ctx context.Context, target string) *box {
	output, errorValue := station.Runtime.RunCommandLine(ctx, []string{"get", "box", target, "--json"})
	if errorValue != nil {
		return nil
	}
	var answered struct {
		Success bool `json:"success"`
		Data    *box `json:"data"`
	}
	if json.Unmarshal(browser.LastJSONLineOf(output), &answered) != nil || !answered.Success {
		return nil
	}
	return answered.Data
}

func (station Station) cornerOfTheFrameAround(ctx context.Context, target string) *box {
	current, frame := station.Desk.frameAround(target)
	if current == nil || frame == "" {
		return current
	}
	around := station.cornerOfTheFrameAround(ctx, frame)
	measured := station.measured(ctx, frame)
	if around == nil || measured == nil {
		return nil
	}
	return &box{X: around.X + measured.X, Y: around.Y + measured.Y}
}

func (station Station) cornerOfTheFrameEnteredBy(ctx context.Context, call commandline.Call) *box {
	if len(call.Line) < 2 || call.Line[0] != "frame" || call.Line[1] == "main" {
		return nil
	}
	return station.boxOf(ctx, call.Line[1])
}

func (desk *desk) frameAround(target string) (*box, string) {
	desk.mutex.Lock()
	defer desk.mutex.Unlock()
	if desk.frames.current == nil {
		return nil, ""
	}
	return desk.frames.current, desk.frames.frameOfRefs[strings.TrimPrefix(target, "@")]
}

func (desk *desk) followTheFrame(step commandline.Step, entered *box) {
	if len(step.Call.Line) == 0 || !step.Envelope().Succeeded() {
		return
	}
	desk.mutex.Lock()
	defer desk.mutex.Unlock()
	switch command := step.Call.Line[0]; {
	case command == "frame" && len(step.Call.Line) > 1 && step.Call.Line[1] != "main":
		desk.frames = frameCorners{current: entered}
	case command == "frame", leavesTheFrame[command]:
		desk.frames = frameCorners{current: &box{}}
	case step.Call.Observes():
		desk.frames.frameOfRefs = frameOfEachRef(snapshotIn(step.Answer.Output))
	}
}

func snapshotIn(output string) string {
	var answered struct {
		Data struct {
			Snapshot string `json:"snapshot"`
		} `json:"data"`
	}
	_ = json.Unmarshal(browser.LastJSONLineOf([]byte(output)), &answered)
	return answered.Data.Snapshot
}

var snapshotLine = regexp.MustCompile(`^( *)- (\S+).*\bref=(e\d+)`)

func frameOfEachRef(snapshot string) map[string]string {
	type openFrame struct {
		depth int
		ref   string
	}
	frames := []openFrame{}
	around := map[string]string{}
	for _, line := range strings.Split(snapshot, "\n") {
		parts := snapshotLine.FindStringSubmatch(line)
		if parts == nil {
			continue
		}
		depth := len(parts[1])
		for len(frames) > 0 && frames[len(frames)-1].depth >= depth {
			frames = frames[:len(frames)-1]
		}
		if len(frames) > 0 {
			around[parts[3]] = frames[len(frames)-1].ref
		}
		if parts[2] == "Iframe" {
			frames = append(frames, openFrame{depth: depth, ref: "@" + parts[3]})
		}
	}
	return around
}
