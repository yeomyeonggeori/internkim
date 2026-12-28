package capabilities

const AwaitedCallPath = "/admin/api/held-call/awaiting"

type ReplyPlace struct {
	RequesterPersonID string `json:"requesterPersonID"`
	Platform          string `json:"platform"`
	ConversationID    string `json:"conversationID"`
	ReplyTargetID     string `json:"replyTargetID"`
	IsThread          bool   `json:"isThread"`
}

type AwaitedCall struct {
	IsAwaiting      bool   `json:"isAwaiting"`
	ToolName        string `json:"toolName"`
	SideEffectClass string `json:"sideEffectClass"`
}

func (awaited AwaitedCall) MayBeAnsweredWith(permissions []string) bool {
	return !awaited.IsAwaiting || ReachesPublicPermission(permissions, PublicPermissionFor(awaited.SideEffectClass))
}

func (awaited AwaitedCall) RefusalToAnswer() string {
	return "a question waits here for the requester's own answer before " + awaited.ToolName + " runs, and this connection may not run that itself, so nothing was sent; the requester answers it in the messenger, or gives this connection the " + PublicPermissionFor(awaited.SideEffectClass) + " permission"
}
