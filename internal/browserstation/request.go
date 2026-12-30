package browserstation

import (
	"time"

	"github.com/yeomyeonggeori/internkim/internal/commandline"
	"github.com/yeomyeonggeori/internkim/pkg/capabilityprotocol"
)

const (
	KindHandOver   commandline.Kind = "hand_over"
	KindTakeBack   commandline.Kind = "take_back"
	KindShowScreen commandline.Kind = "show_screen"
	KindLetGo      commandline.Kind = "let_go"
)

func (request Request) RunsCommands() bool {
	return request.Kind == commandline.KindRead || request.Kind == commandline.KindAct
}

type Request struct {
	RequestID string                          `json:"requestID,omitempty"`
	Program   string                          `json:"program,omitempty"`
	Desktop   DesktopSession                  `json:"desktop,omitzero"`
	Requester string                          `json:"requester"`
	Kind      commandline.Kind                `json:"kind"`
	Commands  [][]string                      `json:"commands,omitempty"`
	Files     []capabilityprotocol.OpenedFile `json:"files,omitempty"`
	HeldUntil time.Time                       `json:"heldUntil,omitzero"`
	CookiesOf string                          `json:"cookiesOf,omitempty"`
	ScreenURL string                          `json:"screenURL,omitempty"`
	HandoffID string                          `json:"handoffID,omitempty"`
}

type DesktopSession struct {
	Name            string `json:"name,omitempty"`
	MacOSHelperPath string `json:"macosHelperPath,omitempty"`
}

type Page struct {
	URL          string `json:"url"`
	SocketURL    string `json:"socketURL"`
	CookieDigest string `json:"cookieDigest,omitempty"`
	Windowed     bool   `json:"windowed,omitempty"`
	ProcessID    int    `json:"processID,omitempty"`
}

type Answer struct {
	RequestID           string          `json:"requestID,omitempty"`
	Error               string          `json:"error,omitempty"`
	Refusal             string          `json:"refusal,omitempty"`
	ChangesWhatItRunsOn bool            `json:"changesWhatItRunsOn,omitempty"`
	Run                 commandline.Run `json:"run"`
	Page                *Page           `json:"page,omitempty"`
}
