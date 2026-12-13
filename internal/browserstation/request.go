package browserstation

import (
	"github.com/yeomyeonggeori/internkim/internal/commandline"
)

type Request struct {
	RequestID string           `json:"requestID,omitempty"`
	Requester string           `json:"requester"`
	Kind      commandline.Kind `json:"kind"`
	Commands  [][]string       `json:"commands"`
}

type Answer struct {
	RequestID           string          `json:"requestID,omitempty"`
	Error               string          `json:"error,omitempty"`
	Refusal             string          `json:"refusal,omitempty"`
	ChangesWhatItRunsOn bool            `json:"changesWhatItRunsOn,omitempty"`
	Run                 commandline.Run `json:"run"`
}
