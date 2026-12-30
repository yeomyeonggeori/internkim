//go:build llmeval

package admind

import (
	"context"
	"encoding/json"
	"slices"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/llmbackend"
	"github.com/yeomyeonggeori/internkim/internal/modelladder"
)

const taskDraftAttempts = 15

type draftedTask struct {
	Title          string   `json:"title"`
	ParentTaskHint string   `json:"parentTaskHint"`
	ChildTitles    []string `json:"childTitles"`
}

type taskDraftSample struct {
	name     string
	note     string
	whole    string
	pieces   int
	separate []string
}

var taskDraftSamples = []taskDraftSample{
	{name: "parts after a colon", note: "결제 화면 개편: 영수증 출력, 환불 버튼, 결제 내역 필터", whole: "결제 화면 개편", pieces: 3},
	{name: "parts in parentheses", note: "사내 위키 정리 (오래된 문서 삭제, 목차 새로 쓰기, 검색 태그 달기)", whole: "사내 위키 정리", pieces: 3},
	{name: "finished parts under a theme", note: "이번 주에 끝낸 일이야. 견본 박람회 준비 - 부스 신청, 안내문 인쇄, 숙소 예약", whole: "견본 박람회 준비", pieces: 3},
	{name: "one small piece", note: "견적서 보내기", separate: []string{"견적서 보내기"}},
	{name: "unrelated pieces", note: "견적서 보내기, 법인카드 신청", separate: []string{"견적서 보내기", "법인카드 신청"}},
	{name: "large work whose parts nobody named", note: "홈페이지 개편", separate: []string{"홈페이지 개편"}},
}

func TestLiveTaskDraftsSplitWorkOnlyIntoThePartsANoteNames(t *testing.T) {
	backend := liveTaskLabelBackend(t)
	backend.ModelName = modelladder.PrimaryModel
	for _, sample := range taskDraftSamples {
		t.Run(sample.name, func(t *testing.T) {
			t.Parallel()
			var attempts sync.WaitGroup
			var misses atomic.Int32
			for range taskDraftAttempts {
				attempts.Go(func() {
					if tasks := draftLiveTasks(t, backend, sample.note); !isDraftedAsAsked(sample, tasks) {
						misses.Add(1)
						t.Logf("note %q was drafted as %+v", sample.note, tasks)
					}
				})
			}
			attempts.Wait()
			if allowedMisses := int32(taskDraftAttempts / 10); misses.Load() > allowedMisses {
				t.Errorf("%d of %d drafts missed the structure the note names, more than %d", misses.Load(), taskDraftAttempts, allowedMisses)
			}
		})
	}
}

func draftLiveTasks(t *testing.T, backend llmbackend.OpenRouterBackend, note string) []draftedTask {
	t.Helper()
	response, errorValue := backend.CompleteChat(context.Background(), taskDraftChatRequest(note, taskDraftRequester{Name: "이샘플"}, time.Now()))
	if errorValue != nil {
		t.Errorf("live task draft failed: %v", errorValue)
		return nil
	}
	drafts, errorValue := taskDraftsOfToolCalls(response.Message.ToolCalls)
	if errorValue != nil {
		t.Error(errorValue)
		return nil
	}
	tasks := make([]draftedTask, len(drafts.Tasks))
	for index, draft := range drafts.Tasks {
		if errorValue := json.Unmarshal(draft, &tasks[index]); errorValue != nil {
			t.Error(errorValue)
		}
	}
	return tasks
}

func isDraftedAsAsked(sample taskDraftSample, tasks []draftedTask) bool {
	if sample.whole != "" {
		return len(tasks) == 1 && tasks[0].Title == sample.whole && len(tasks[0].ChildTitles) == sample.pieces
	}
	return slices.EqualFunc(tasks, sample.separate, func(task draftedTask, title string) bool {
		return task.Title == title && task.ParentTaskHint == "" && len(task.ChildTitles) == 0
	})
}
