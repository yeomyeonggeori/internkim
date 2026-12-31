package embeddingserver

import "github.com/yeomyeonggeori/internkim/internal/litertlm"

type Engine interface {
	Embed(text string) ([]float32, error)
	Close()
}

type Opener func(litertlm.Accelerator) (Engine, error)
