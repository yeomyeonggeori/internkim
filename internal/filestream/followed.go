package filestream

import (
	"encoding/json"
	"errors"
	"io/fs"
	"os"

	"github.com/yeomyeonggeori/internkim/internal/durablefile"
)

const followedFileMode = 0o600

type Followed struct {
	Path string
}

type followedState struct {
	CompanyID string `json:"companyID"`
	Sequence  int64  `json:"sequence"`
}

func (followed Followed) Sequence(companyID string) int64 {
	document, errorValue := os.ReadFile(followed.Path)
	if errorValue != nil {
		return 0
	}
	var state followedState
	if errorValue := json.Unmarshal(document, &state); errorValue != nil || state.CompanyID != companyID {
		return 0
	}
	return state.Sequence
}

func (followed Followed) Keep(companyID string, sequence int64) error {
	document, errorValue := json.Marshal(followedState{CompanyID: companyID, Sequence: sequence})
	if errorValue != nil {
		return errorValue
	}
	return durablefile.Write(followed.Path, document, followedFileMode)
}

func (followed Followed) Forget() error {
	errorValue := os.Remove(followed.Path)
	if errors.Is(errorValue, fs.ErrNotExist) {
		return nil
	}
	return errorValue
}
