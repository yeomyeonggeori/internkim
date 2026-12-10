package capabilityd

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
	"github.com/yeomyeonggeori/internkim/internal/commandline"
)

type commandLinesInput struct {
	Commands [][]string `json:"commands"`
}

var commandKindByToolName = map[string]commandline.Kind{
	desktopReadToolName: commandline.KindRead,
	desktopActToolName:  commandline.KindAct,
	browserReadToolName: commandline.KindRead,
	browserActToolName:  commandline.KindAct,
}

type commandLinesResult struct {
	Output      string                     `json:"output"`
	Attachments []workspaceImageAttachment `json:"attachments,omitempty"`
}

func attachmentsOf(run commandline.Run, provider string, capturedAt time.Time) []workspaceImageAttachment {
	attachments := []workspaceImageAttachment{}
	for _, step := range run.Steps {
		if len(step.Picture) == 0 {
			continue
		}
		attachments = append(attachments, workspaceImageAttachment{
			Filename:      fmt.Sprintf("%s-%s-%d.%s", provider, capturedAt.UTC().Format("20060102T150405Z"), len(attachments)+1, strings.TrimPrefix(step.PictureType, "image/")),
			ContentType:   step.PictureType,
			SizeBytes:     int64(len(step.Picture)),
			ContentBase64: base64.StdEncoding.EncodeToString(step.Picture),
		})
	}
	return attachments
}

type interruptionExplainer func(error) (message string, isExplained bool)

func interruptionAsItSays(errorValue error) (string, bool) {
	return errorValue.Error(), true
}

func commandLinesResponse(toolName string, provider string, run commandline.Run, explain interruptionExplainer) (capabilities.ToolInvokeResponse, error) {
	if run.Interruption != nil {
		return interruptedResponse(toolName, provider, run, explain)
	}
	output := run.Output()
	if run.Failure != "" {
		return commandFailedResponse(toolName, provider, output), nil
	}
	document, errorValue := json.Marshal(commandLinesResult{Output: output, Attachments: attachmentsOf(run, provider, time.Now())})
	if errorValue != nil {
		return capabilities.ToolInvokeResponse{}, errorValue
	}
	return capabilitySuccessResponseFrom(toolName, "ok", document, capabilityResponseOrigin{
		Provider:        provider,
		SelectedBackend: capabilities.LLMBackendDevice,
		Content:         output,
	})
}

func interruptedResponse(toolName string, provider string, run commandline.Run, explain interruptionExplainer) (capabilities.ToolInvokeResponse, error) {
	message, isExplained := explain(run.Interruption)
	if !isExplained && len(run.Steps) == 0 {
		return capabilities.ToolInvokeResponse{}, run.Interruption
	}
	return commandFailedResponse(toolName, provider, run.Report(message)), nil
}

func commandFailedResponse(toolName string, provider string, message string) capabilities.ToolInvokeResponse {
	return capabilities.ToolInvokeResponse{
		Provider:        provider,
		SelectedBackend: capabilities.LLMBackendDevice,
		ToolName:        toolName,
		Outcome:         capabilities.ToolOutcomeFailed,
		Status:          "error",
		Content:         message,
		IsError:         true,
	}
}

func commandLinesRefusal(errorValue error, actToolName string) string {
	return refusalNamingTheAct(errorValue.Error(), errors.Is(errorValue, commandline.ErrChangesWhatItRunsOn), actToolName)
}

func refusalNamingTheAct(refusal string, changesWhatItRunsOn bool, actToolName string) string {
	if !changesWhatItRunsOn {
		return refusal
	}
	return refusal + "; call " + actToolName + " with the same commands"
}

func decodeCommandLinesInput(input json.RawMessage) (commandLinesInput, error) {
	var decoded commandLinesInput
	if errorValue := json.Unmarshal(input, &decoded); errorValue != nil {
		return commandLinesInput{}, errors.New("the tool input is not valid json: " + errorValue.Error())
	}
	return decoded, nil
}
