package wordsserver

import (
	"context"
	"sync"

	"github.com/yeomyeonggeori/internkim/internal/hostassets"
	"github.com/yeomyeonggeori/internkim/internal/runtime/blueclaw"
)

type KeptModel struct {
	keeper  hostassets.Keeper
	asset   blueclaw.HostAsset
	stopped chan error
	keep    sync.Once
}

func NewKeptModel(storePath string, version string) *KeptModel {
	asset := blueclaw.WordsModelAsset()
	model := &KeptModel{
		keeper: hostassets.Keeper{
			StorePath:    storePath,
			Version:      version,
			Assets:       []blueclaw.HostAsset{asset},
			VersionsKept: blueclaw.HostVersionsKept,
		},
		asset:   asset,
		stopped: make(chan error, 1),
	}
	if hostassets.HasKeptAnything(storePath) {
		model.Fetch()
	}
	return model
}

func (model *KeptModel) Path() (string, bool) {
	return hostassets.PresentBlobPath(model.keeper.StorePath, model.asset)
}

func (model *KeptModel) Fetch() {
	model.keep.Do(func() {
		go func() { model.stopped <- model.keeper.Run(context.Background()) }()
	})
}

func (model *KeptModel) Stopped() <-chan error { return model.stopped }
