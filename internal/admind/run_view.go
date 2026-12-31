package admind

import (
	"encoding/json"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

type runSummary struct {
	TaskRunID            string  `json:"taskRunID"`
	Status               string  `json:"status"`
	RequesterPersonID    string  `json:"requesterPersonID"`
	RequesterDisplayName string  `json:"requesterDisplayName,omitempty"`
	OriginConversationID string  `json:"originConversationID,omitempty"`
	OriginReplyTargetID  string  `json:"originReplyTargetID,omitempty"`
	Prompt               string  `json:"prompt,omitempty"`
	Result               string  `json:"result,omitempty"`
	FailureReason        string  `json:"failureReason,omitempty"`
	IsContentWithheld    bool    `json:"isContentWithheld"`
	LLMCostUSD           float64 `json:"llmCostUSD,omitempty"`
	LLMCallCount         int     `json:"llmCallCount,omitempty"`
	CreatedAt            string  `json:"createdAt"`
	UpdatedAt            string  `json:"updatedAt"`
}

type recordedRun struct {
	runSummary
	HeldCall *recordedHeldCall `json:"heldCall"`
}

type recordedHeldCall struct {
	HoldID          string          `json:"holdID"`
	ToolName        string          `json:"toolName"`
	SideEffectClass string          `json:"sideEffectClass"`
	Question        string          `json:"question"`
	Input           json.RawMessage `json:"input"`
	OffersChoices   bool            `json:"offersChoices"`
}

type heldCallView struct {
	HoldID        string `json:"holdID"`
	ToolName      string `json:"toolName"`
	Question      string `json:"question"`
	Permission    string `json:"permission"`
	OffersChoices bool   `json:"offersChoices"`
	Input         string `json:"input,omitempty"`
}

type listedRunView struct {
	runSummary
	HeldCall *heldCallView `json:"heldCall,omitempty"`
}

func listedRunViewOf(run recordedRun) listedRunView {
	held := heldCallViewOf(run.HeldCall)
	if held != nil {
		held.Input = ""
	}
	return listedRunView{runSummary: run.runSummary, HeldCall: held}
}

func heldCallViewOf(held *recordedHeldCall) *heldCallView {
	if held == nil {
		return nil
	}
	return &heldCallView{
		HoldID:        held.HoldID,
		ToolName:      held.ToolName,
		Question:      held.Question,
		Permission:    capabilities.PublicPermissionFor(held.SideEffectClass),
		OffersChoices: held.OffersChoices,
		Input:         string(held.Input),
	}
}
