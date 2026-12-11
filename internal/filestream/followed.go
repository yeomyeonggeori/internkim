package filestream

import (
	"encoding/json"
	"errors"
	"io/fs"
	"os"

	"github.com/yeomyeonggeori/internkim/internal/durablefile"
	"github.com/yeomyeonggeori/internkim/internal/hostbackup"
)

const followedFileMode = 0o600

type Followed struct {
	Path string
}

type FollowedPosition struct {
	Sequence         int64                  `json:"sequence"`
	IsProjectionOwed bool                   `json:"isProjectionOwed"`
	Unowned          []hostbackup.Ownership `json:"unowned"`
}

type followedState struct {
	CompanyID string `json:"companyID"`
	FollowedPosition
}

func (followed Followed) Position(companyID string) FollowedPosition {
	document, errorValue := os.ReadFile(followed.Path)
	if errorValue != nil {
		return FollowedPosition{}
	}
	var state followedState
	if errorValue := json.Unmarshal(document, &state); errorValue != nil || state.CompanyID != companyID {
		return FollowedPosition{}
	}
	return state.FollowedPosition
}

func (followed Followed) Keep(companyID string, position FollowedPosition) error {
	document, errorValue := json.Marshal(followedState{CompanyID: companyID, FollowedPosition: position})
	if errorValue != nil {
		return errorValue
	}
	return durablefile.Write(followed.Path, document, followedFileMode)
}

func (followed Followed) IsKept() bool {
	_, errorValue := os.Stat(followed.Path)
	return errorValue == nil
}

func (followed Followed) Forget() error {
	errorValue := os.Remove(followed.Path)
	if errors.Is(errorValue, fs.ErrNotExist) {
		return nil
	}
	return errorValue
}
