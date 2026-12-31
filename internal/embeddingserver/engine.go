package embeddingserver

import "errors"

var ErrInputRefused = errors.New("the embedding model refuses this input")

type Accelerator string

const (
	GPU Accelerator = "gpu"
	CPU Accelerator = "cpu"
)

type Engine interface {
	Embed(text string) ([]float32, error)
	Close()
}

type Opener func(Accelerator) (Engine, error)
