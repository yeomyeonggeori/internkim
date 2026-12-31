package embeddingserver

import (
	"fmt"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/litertlm"
)

const (
	trialText   = "title: none | text: 이샘플 checks the payroll file on the 25th of every month."
	trialRounds = 3
)

// OpenFaster times the GPU against the CPU because a computer with no GPU can
// still answer as if it had one: Mesa's software rasterizer is a Vulkan driver
// (https://docs.mesa3d.org/drivers/llvmpipe.html).
func OpenFaster(open Opener, report func(format string, values ...any)) (Engine, error) {
	onGPU, gpuPace, gpuError := openAndTime(open, litertlm.GPU)
	if gpuError != nil {
		report("embedding on the CPU, because no GPU does it here: %v", gpuError)
		return open(litertlm.CPU)
	}
	onCPU, cpuPace, cpuError := openAndTime(open, litertlm.CPU)
	if cpuError != nil {
		report("embedding on the GPU, because the CPU does not: %v", cpuError)
		return onGPU, nil
	}
	if cpuPace < gpuPace {
		onGPU.Close()
		report("embedding on the CPU: a short text takes it %s and the GPU %s", cpuPace, gpuPace)
		return onCPU, nil
	}
	onCPU.Close()
	report("embedding on the GPU: a short text takes it %s and the CPU %s", gpuPace, cpuPace)
	return onGPU, nil
}

func openAndTime(open Opener, accelerator litertlm.Accelerator) (Engine, time.Duration, error) {
	engine, errorValue := open(accelerator)
	if errorValue != nil {
		return nil, 0, errorValue
	}
	pace, errorValue := timeOneShortText(engine)
	if errorValue != nil {
		engine.Close()
		return nil, 0, fmt.Errorf("the %s opened the model and could not embed with it: %w", accelerator, errorValue)
	}
	return engine, pace, nil
}

func timeOneShortText(engine Engine) (time.Duration, error) {
	if _, errorValue := engine.Embed(trialText); errorValue != nil {
		return 0, errorValue
	}
	fastest := time.Duration(0)
	for round := range trialRounds {
		started := time.Now()
		if _, errorValue := engine.Embed(trialText); errorValue != nil {
			return 0, errorValue
		}
		if taken := time.Since(started); round == 0 || taken < fastest {
			fastest = taken
		}
	}
	return fastest, nil
}
