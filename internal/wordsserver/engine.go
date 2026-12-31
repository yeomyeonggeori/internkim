package wordsserver

import (
	"fmt"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/litertlm"
)

const (
	finishedByItself  = "stop"
	finishedAtLongest = "length"

	slowestUsableTrial = 15 * time.Second
	trialTokens        = 8
)

type Message struct {
	Role    string `json:"role"`
	Content string `json:"content"`
}

type Request struct {
	Messages      []Message
	Schema        string
	LongestTokens int
}

type Completion struct {
	Text         string
	FinishReason string
}

type Engine interface {
	Complete(Request) (Completion, error)
	Close()
}

type Opener func(modelPath string, accelerator litertlm.Accelerator) (Engine, error)

// OpenUsable gives a GPU one short trial because a computer with no GPU can
// still answer as if it had one: Mesa's software rasterizer is a Vulkan driver
// (https://docs.mesa3d.org/drivers/llvmpipe.html).
func OpenUsable(open Opener, modelPath string, report func(format string, values ...any)) (Engine, error) {
	onGPU, errorValue := open(modelPath, litertlm.GPU)
	if errorValue == nil {
		if errorValue = tryOut(onGPU); errorValue == nil {
			return onGPU, nil
		}
		onGPU.Close()
	}
	report("answering on the CPU, because the GPU does not: %v", errorValue)
	return open(modelPath, litertlm.CPU)
}

func tryOut(engine Engine) error {
	started := time.Now()
	if _, errorValue := engine.Complete(Request{Messages: []Message{{Role: "user", Content: "Say hello."}}, LongestTokens: trialTokens}); errorValue != nil {
		return errorValue
	}
	if taken := time.Since(started); taken > slowestUsableTrial {
		return fmt.Errorf("a greeting took %s", taken.Round(time.Second))
	}
	return nil
}
