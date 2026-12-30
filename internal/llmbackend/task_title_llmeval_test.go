//go:build llmeval

package llmbackend

import (
	"context"
	"encoding/json"
	"sync"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

const taskTitleAttempts = 20

type taskTitleSample struct {
	name    string
	request string
	title   string
}

var taskTitleSamples = []taskTitleSample{
	{name: "planned behind the title", request: "업무 추가해줘: 견본 카드 지원 (예정)", title: "견본 카드 지원"},
	{name: "done behind the title", request: "업무 추가해줘: 샘플 박람회 참가 (완료)", title: "샘플 박람회 참가"},
	{name: "done before the title", request: "업무 추가해줘: [완료] 견본 기획안 전달", title: "견본 기획안 전달"},
	{name: "under way behind the title", request: "할 일에 넣어줘 - 이용약관 검토 (진행 중)", title: "이용약관 검토"},
	{name: "due date behind the title", request: "업무 추가해줘: 견적서 검토 (~2027년 1월 8일)", title: "견적서 검토"},
	{name: "parentheses that say what the work is", request: "업무 추가해줘: 결제 화면 개편 (영수증, 환불)", title: "결제 화면 개편 (영수증, 환불)"},
	{name: "month that says which work it is", request: "업무 추가해줘: 1월 정산 자료 정리", title: "1월 정산 자료 정리"},
}

func TestOpenRouterLiveTaskTitleNamesOnlyTheWork(t *testing.T) {
	backend, _ := liveOpenRouterBackendFromEnv(t)
	schema := testActionSchemaForDescriptors(t, []capabilities.Descriptor{
		findLiveDescriptor(t, capabilities.DefaultToolDescriptors(), "task_add"),
	})
	for _, sample := range taskTitleSamples {
		t.Run(sample.name, func(t *testing.T) {
			t.Parallel()
			for _, title := range askForTaskTitles(t, backend, schema, sample.request) {
				if title != sample.title {
					t.Errorf("asked %q, got the title %q, want %q", sample.request, title, sample.title)
				}
			}
		})
	}
}

func askForTaskTitles(t *testing.T, backend OpenRouterBackend, schema json.RawMessage, request string) []string {
	t.Helper()
	titles := make([]string, taskTitleAttempts)
	var attempts sync.WaitGroup
	for attempt := range titles {
		attempts.Go(func() {
			titles[attempt] = askForTaskTitle(t, backend, schema, request)
		})
	}
	attempts.Wait()
	t.Logf("titles: %q", titles)
	return titles
}

func askForTaskTitle(t *testing.T, backend OpenRouterBackend, schema json.RawMessage, request string) string {
	t.Helper()
	response, errorValue := backend.CompleteStructured(context.Background(), StructuredRequest{
		Messages: []Message{{Role: "user", Content: request}},
		StructuredOutputSchema: StructuredOutputSchema{
			Name:               "bluecollar_agent_turn_action",
			Document:           schema,
			IsStrictlyEnforced: true,
		},
	})
	if errorValue != nil {
		t.Errorf("live tool call failed: %v", errorValue)
		return ""
	}
	var action struct {
		ToolInput struct {
			Title string `json:"title"`
		} `json:"toolInput"`
	}
	if errorValue := json.Unmarshal([]byte(response.Content), &action); errorValue != nil {
		t.Errorf("could not parse action %q: %v", response.Content, errorValue)
		return ""
	}
	if action.ToolInput.Title == "" {
		t.Errorf("expected task_add with a title, got %s", response.Content)
	}
	return action.ToolInput.Title
}
