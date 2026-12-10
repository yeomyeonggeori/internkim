package browserstation

import (
	"github.com/yeomyeonggeori/internkim/internal/browser"
	"github.com/yeomyeonggeori/internkim/internal/commandline"
)

type Request struct {
	RequestID string                `json:"requestID,omitempty"`
	Requester string                `json:"requester"`
	Kind      commandline.Kind      `json:"kind"`
	Commands  [][]string            `json:"commands"`
	ResumeAt  int                   `json:"resumeAt,omitempty"`
	Resend    []browser.HeldRequest `json:"resend,omitempty"`
}

type Answer struct {
	RequestID           string                    `json:"requestID,omitempty"`
	Error               string                    `json:"error,omitempty"`
	Sent                []browser.WithheldRequest `json:"sent,omitempty"`
	Unsent              *Unsent                   `json:"unsent,omitempty"`
	Refusal             string                    `json:"refusal,omitempty"`
	ChangesWhatItRunsOn bool                      `json:"changesWhatItRunsOn,omitempty"`
	Withheld            []browser.HeldRequest     `json:"withheld,omitempty"`
	Run                 commandline.Run           `json:"run"`
}

type Unsent struct {
	Request browser.WithheldRequest `json:"request"`
	Reason  string                  `json:"reason"`
}
