package admind

import (
	"encoding/json"
	"strings"

	"github.com/yeomyeonggeori/blueprotocol/agentcontract"
	"github.com/yeomyeonggeori/blueprotocol/toolcontract"
)

const (
	toolCallRunning   = "running"
	toolCallSucceeded = "succeeded"
	toolCallFailed    = "failed"
	toolCallCancelled = "cancelled"
)

type runToolCall struct {
	ToolName  string `json:"toolName"`
	Status    string `json:"status"`
	StartedAt string `json:"startedAt"`
	EndedAt   string `json:"endedAt,omitempty"`
	Failure   string `json:"failure,omitempty"`

	observationID string
}

func toolCallsIn(taskEvents []recordedTaskEvent) []runToolCall {
	calls := []runToolCall{}
	for _, taskEvent := range taskEvents {
		if toolName, isRequest := agentcontract.ToolTaskEventToolName(taskEvent.Name, agentcontract.ToolTaskEventRequestedSuffix); isRequest {
			requested := agentcontract.ToolCallRecordOf[agentcontract.ToolCallRequested](taskEvent.Body)
			calls = append(calls, runToolCall{ToolName: toolName, Status: toolCallRunning, StartedAt: taskEvent.CreatedAt, observationID: requested.ObservationID})
			continue
		}
		endToolCall(calls, taskEvent)
	}
	return calls
}

func endToolCall(calls []runToolCall, taskEvent recordedTaskEvent) {
	if toolName, isResult := agentcontract.ToolTaskEventToolName(taskEvent.Name, agentcontract.ToolTaskEventResultSuffix); isResult {
		result := agentcontract.ToolCallRecordOf[agentcontract.ToolCallResult](taskEvent.Body)
		if call := runningToolCall(calls, toolName, result.ObservationID); call != nil {
			call.Status, call.Failure, call.EndedAt = toolCallSucceeded, failureTextOf(result), taskEvent.CreatedAt
			if result.Failure != nil {
				call.Status = toolCallFailed
			}
		}
		return
	}
	if toolName, isCancelled := agentcontract.ToolTaskEventToolName(taskEvent.Name, agentcontract.ToolTaskEventCancelledSuffix); isCancelled {
		cancelled := agentcontract.ToolCallRecordOf[agentcontract.ToolCallCancelled](taskEvent.Body)
		if call := runningToolCall(calls, toolName, cancelled.ObservationID); call != nil {
			call.Status, call.EndedAt = toolCallCancelled, taskEvent.CreatedAt
		}
	}
}

func runningToolCall(calls []runToolCall, toolName string, observationID string) *runToolCall {
	for index := range calls {
		call := &calls[index]
		if call.Status == toolCallRunning && call.ToolName == toolName && call.observationID == observationID {
			return call
		}
	}
	return nil
}

func failureTextOf(result agentcontract.ToolCallResult) string {
	if result.Failure == nil {
		return ""
	}
	return firstNonEmpty(result.Failure.UserSafeSummary, result.Summary, kindOf(*result.Failure))
}

func kindOf(failure toolcontract.ToolFailure) string {
	return firstNonEmpty(string(failure.Kind), failure.Code)
}

const launchOriginEventName = "blueclaw.launch.origin"

var answerReplyKindsByPreference = []string{"success", "user_notice"}

func requestMessageIDIn(taskEvents []recordedTaskEvent, conversationID string) string {
	for _, taskEvent := range taskEvents {
		if taskEvent.Name != agentcontract.TaskEventAgentTaskLaunched && taskEvent.Name != launchOriginEventName {
			continue
		}
		var launch struct {
			SourceReference string `json:"sourceReference"`
		}
		_ = json.Unmarshal([]byte(taskEvent.Body), &launch)
		return messageIDOfSourceReference(launch.SourceReference, conversationID)
	}
	return ""
}

func messageIDOfSourceReference(sourceReference string, conversationID string) string {
	parts := strings.Split(sourceReference, ":")
	if len(parts) != 4 || parts[2] == "" || parts[2] != conversationID[strings.LastIndex(conversationID, ":")+1:] {
		return ""
	}
	return parts[3]
}

func answerMessageIDIn(taskEvents []recordedTaskEvent) string {
	latest := map[string]string{}
	for _, taskEvent := range taskEvents {
		if taskEvent.Name != agentcontract.TaskEventConnectorReplySent {
			continue
		}
		var reply struct {
			ReplyKind  string `json:"replyKind"`
			DispatchID string `json:"dispatchID"`
		}
		_ = json.Unmarshal([]byte(taskEvent.Body), &reply)
		if reply.DispatchID != "" && !strings.Contains(reply.DispatchID, ":") {
			latest[reply.ReplyKind] = reply.DispatchID
		}
	}
	for _, replyKind := range answerReplyKindsByPreference {
		if latest[replyKind] != "" {
			return latest[replyKind]
		}
	}
	return ""
}
