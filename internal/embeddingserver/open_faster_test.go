package embeddingserver

import (
	"errors"
	"testing"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/litertlm"
)

type pacedEngine struct {
	pace     time.Duration
	failure  error
	isClosed bool
}

func (engine *pacedEngine) Embed(string) ([]float32, error) {
	time.Sleep(engine.pace)
	return []float32{1}, engine.failure
}

func (engine *pacedEngine) Close() { engine.isClosed = true }

func ignoreReport(string, ...any) {}

func openerOf(engines map[litertlm.Accelerator]*pacedEngine) Opener {
	return func(accelerator litertlm.Accelerator) (Engine, error) {
		engine, isThere := engines[accelerator]
		if !isThere {
			return nil, errors.New("this computer has none")
		}
		return engine, nil
	}
}

func TestTheFasterOfTheGPUAndTheCPUIsKeptAndTheOtherClosed(t *testing.T) {
	const quick, slow = time.Millisecond, 20 * time.Millisecond
	for name, paces := range map[string]struct {
		gpu, cpu time.Duration
		kept     litertlm.Accelerator
	}{
		"a real GPU":                  {gpu: quick, cpu: slow, kept: litertlm.GPU},
		"a GPU the CPU only imitates": {gpu: slow, cpu: quick, kept: litertlm.CPU},
	} {
		engines := map[litertlm.Accelerator]*pacedEngine{litertlm.GPU: {pace: paces.gpu}, litertlm.CPU: {pace: paces.cpu}}

		kept, errorValue := OpenFaster(openerOf(engines), ignoreReport)
		if errorValue != nil {
			t.Fatalf("%s: %v", name, errorValue)
		}

		if kept != Engine(engines[paces.kept]) {
			t.Errorf("%s: the %s was not kept", name, paces.kept)
		}
		for accelerator, engine := range engines {
			if engine.isClosed == (accelerator == paces.kept) {
				t.Errorf("%s: the %s is closed: %v", name, accelerator, engine.isClosed)
			}
		}
	}
}

func TestAComputerWithoutAGPUEmbedsOnItsCPU(t *testing.T) {
	onCPU := &pacedEngine{}

	kept, errorValue := OpenFaster(openerOf(map[litertlm.Accelerator]*pacedEngine{litertlm.CPU: onCPU}), ignoreReport)

	if errorValue != nil || kept != Engine(onCPU) || onCPU.isClosed {
		t.Fatalf("kept %v, closed %v: %v", kept, onCPU.isClosed, errorValue)
	}
}

func TestAGPUThatOpensTheModelAndCannotEmbedIsClosedForTheCPU(t *testing.T) {
	broken, onCPU := &pacedEngine{failure: errors.New("device lost")}, &pacedEngine{}

	kept, errorValue := OpenFaster(openerOf(map[litertlm.Accelerator]*pacedEngine{litertlm.GPU: broken, litertlm.CPU: onCPU}), ignoreReport)

	if errorValue != nil || kept != Engine(onCPU) || !broken.isClosed {
		t.Fatalf("kept %v, the broken one closed %v: %v", kept, broken.isClosed, errorValue)
	}
}

func TestAComputerThatEmbedsOnNeitherSaysSo(t *testing.T) {
	if kept, errorValue := OpenFaster(openerOf(nil), ignoreReport); errorValue == nil {
		t.Fatalf("no engine opened and %v was kept", kept)
	}
}
