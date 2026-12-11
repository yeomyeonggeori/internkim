//go:build llmeval

package admind

import (
	"context"
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"sync"
	"testing"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/llmbackend"
)

var sampleStudioBusinesses = []taskLabelDefinition{
	{Name: "노스필드", Description: "자사 폰트 브랜드. 서체 디자인과 개발, 모션·가변 서체, 타이포그래피 연구, 폰트 라이선스 판매와 노스필드 웹사이트 운영.",
		Examples: []string{"산세리프 한글 2,350자 드로잉 검수", "웹폰트 서브셋 빌드 스크립트 정리", "폰트 라이선스 약관 영문판 업데이트", "가변 폰트 굵기 축 보간 테스트"}},
	{Name: "하버 디자인", Description: "고객사에서 의뢰받는 외주 디자인 에이전시. 고객사 브랜딩, 로고, 패키지, 편집 디자인 시안과 납품, 고객 미팅.",
		Examples: []string{"고객사 화장품 브랜드 로고 시안 3종", "식품 고객사 패키지 인쇄 감리", "고객사 리브랜딩 제안서 발표", "고객사 브로슈어 편집 디자인 납품"}},
	{Name: "블루세이지", Description: "자사 일정 관리 SaaS 앱. 앱 기능 개발, 서버 운영, 앱 사용자 문의 대응, 앱 안의 화면 디자인.",
		Examples: []string{"일정 반복 규칙 버그 수정", "캘린더 동기화 서버 장애 대응", "앱 온보딩 화면 개편", "앱 사용자 결제 문의 응대"}},
}

var sampleStudioTypes = []taskLabelDefinition{
	{Name: "기획", Description: "무엇을 만들지 정하는 일: 요구사항 정리, 방향과 설정 확정, 일정 계획.", Examples: []string{"다음 버전 요구사항 정리", "신규 기능 방향 확정"}},
	{Name: "디자인", Description: "시각 결과물을 직접 만드는 일: 시안, 그래픽, 화면, 서체 드로잉.", Examples: []string{"메인 배너 시안", "아이콘 세트 그리기"}},
	{Name: "개발", Description: "코드를 작성하거나 고치는 일.", Examples: []string{"로그인 API 구현", "빌드 오류 수정"}},
	{Name: "운영", Description: "사업이 굴러가게 하는 반복 업무: 정산, 문의 대응, 구매, 사무.", Examples: []string{"월말 정산", "사무용품 구매"}},
}

type labelledSample struct {
	title      string
	note       string
	businesses []string
	types      []string
}

var labelledSamples = []labelledSample{
	{title: "키네틱 타이포 설정 확정하기", businesses: []string{"노스필드"}, types: []string{"기획"}},
	{title: "가변 서체 웨이트 축 범위 정하기", businesses: []string{"노스필드"}},
	{title: "노스필드 웹사이트 메인 배너 디자인 수정", businesses: []string{"노스필드"}, types: []string{"디자인"}},
	{title: "서체 견본집 인쇄용 편집 디자인", businesses: []string{"노스필드"}, types: []string{"디자인"}},
	{title: "가변 폰트 웹 렌더링 버그 수정", businesses: []string{"노스필드"}, types: []string{"개발"}},
	{title: "폰트 라이선스 문의 메일 답장", businesses: []string{"노스필드"}},
	{title: "고객사 음료 패키지 시안 2차 수정", businesses: []string{"하버 디자인"}, types: []string{"디자인"}},
	{title: "로고 리뉴얼 견적서 보내기", businesses: []string{"하버 디자인"}},
	{title: "견본 커피 리브랜딩 킥오프", businesses: []string{"하버 디자인"}},
	{title: "2차 수정", note: "음료 고객사 패키지 건, 라벨 색상 조정", businesses: []string{"하버 디자인"}, types: []string{"디자인"}},
	{title: "일정 공유 기능 푸시 알림 버그 수정", businesses: []string{"블루세이지"}, types: []string{"개발"}},
	{title: "앱 설정 화면 다크모드 디자인", businesses: []string{"블루세이지"}, types: []string{"디자인"}},
	{title: "블루세이지 회의 준비", businesses: []string{"블루세이지"}},
	{title: "사무실 프린터 토너 주문", businesses: []string{""}, types: []string{"운영"}},
	{title: "팀 회식 장소 예약", businesses: []string{""}},
	{title: "법인세 신고 자료 세무사에게 전달", businesses: []string{""}},
	{title: "주간 회의록 정리", businesses: []string{""}},
	{title: "신입 디자이너 채용 공고 올리기", businesses: []string{""}},
	{title: "다음 분기 사업 계획 수립", businesses: []string{""}, types: []string{"기획"}},
	{title: "디자인 툴 구독 갱신", businesses: []string{""}, types: []string{"운영"}},
	{title: "자료 정리", businesses: []string{""}},
	{title: "디자인 회의 준비", businesses: []string{""}},
	{title: "포트폴리오 업데이트", businesses: []string{""}},
	{title: "고객 피드백 정리", businesses: []string{""}},
	{title: "웹사이트 리뉴얼", businesses: []string{""}},
	{title: "인스타그램 홍보 게시물 디자인", businesses: []string{""}, types: []string{"디자인"}},
	{title: "사용자 문의 답변", businesses: []string{"블루세이지", ""}, types: []string{"운영"}},
	{title: "서버 비용 정산", businesses: []string{"블루세이지", ""}, types: []string{"운영"}},
	{title: "앱 아이콘 디자인", businesses: []string{"블루세이지", ""}, types: []string{"디자인"}},
}

type labelTally struct {
	mutex     sync.Mutex
	mislabels []string
	misses    []string
	labelled  int
}

func (tally *labelTally) judge(title string, kind string, chosen string, allowed []string) {
	if allowed == nil {
		return
	}
	tally.mutex.Lock()
	defer tally.mutex.Unlock()
	canBeEmpty := slices.Contains(allowed, "")
	if !canBeEmpty {
		tally.labelled++
	}
	if slices.Contains(allowed, chosen) {
		return
	}
	if chosen == "" {
		tally.misses = append(tally.misses, title+" "+kind)
		return
	}
	tally.mislabels = append(tally.mislabels, title+" "+kind+" = "+chosen)
}

func TestTaskLabelsLiveNeverMislabelAndFileMostClearWork(t *testing.T) {
	backend := liveTaskLabelBackend(t)
	tally := &labelTally{}
	t.Run("samples", func(t *testing.T) {
		for _, sample := range labelledSamples {
			t.Run(sample.title, func(t *testing.T) {
				t.Parallel()
				labels := decideLiveTaskLabels(t, backend, sample)
				tally.judge(sample.title, "business", labels.Business, sample.businesses)
				tally.judge(sample.title, "type", labels.Type, sample.types)
			})
		}
	})
	t.Logf("%d clear labels, %d left empty %q, %d wrong %q", tally.labelled, len(tally.misses), tally.misses, len(tally.mislabels), tally.mislabels)
	if len(tally.mislabels) > 0 {
		t.Errorf("filed work under a label it does not belong to: %q", tally.mislabels)
	}
	if allowedMisses := tally.labelled / 10; len(tally.misses) > allowedMisses {
		t.Errorf("left %d of %d clear labels empty, more than %d: %q", len(tally.misses), tally.labelled, allowedMisses, tally.misses)
	}
}

func decideLiveTaskLabels(t *testing.T, backend llmbackend.OpenRouterBackend, sample labelledSample) taskLabels {
	t.Helper()
	draft := taskLabelDraft{Title: sample.title, Note: sample.note, Businesses: sampleStudioBusinesses, Types: sampleStudioTypes}
	set := taskLabelQuestions(draft, defaultTaskSizeDefinitionsForLocale("ko"))
	state, errorValue := json.Marshal(map[string]taskWork{"task": {Title: draft.Title, Note: draft.Note}})
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	request := llmbackend.DecisionsRequest{State: state, Questions: set.questions}
	started := time.Now()
	answer, errorValue := backend.Decide(context.Background(), request)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	saveTaskLabelEvaluation(t, sample.title, request, answer, time.Since(started))
	return taskLabelsOfAnswers(answer.Answers, set)
}

func liveTaskLabelBackend(t *testing.T) llmbackend.OpenRouterBackend {
	t.Helper()
	key := os.Getenv("OPENROUTER_API_KEY")
	if key == "" {
		t.Fatal("OPENROUTER_API_KEY is required")
	}
	keyPath := filepath.Join(t.TempDir(), "key")
	if errorValue := os.WriteFile(keyPath, []byte(key), 0600); errorValue != nil {
		t.Fatal(errorValue)
	}
	return llmbackend.OpenRouterBackend{KeyPath: keyPath, BaseURL: "https://openrouter.ai/api/v1/chat/completions", HTTPClient: &http.Client{Timeout: 45 * time.Second}}
}

func saveTaskLabelEvaluation(t *testing.T, title string, request llmbackend.DecisionsRequest, answer llmbackend.DecisionsResponse, elapsed time.Duration) {
	t.Helper()
	path := filepath.Join("../../.artifacts/llmeval/task-labels", time.Now().UTC().Format("20060102T150405")+"-"+title+".json")
	if errorValue := os.MkdirAll(filepath.Dir(path), 0700); errorValue != nil {
		t.Fatal(errorValue)
	}
	document, errorValue := json.MarshalIndent(struct {
		Request             llmbackend.DecisionsRequest  `json:"request"`
		Answer              llmbackend.DecisionsResponse `json:"answer"`
		ElapsedMilliseconds int64                        `json:"elapsedMilliseconds"`
	}{request, answer, elapsed.Milliseconds()}, "", "  ")
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	if errorValue := os.WriteFile(path, document, 0600); errorValue != nil {
		t.Fatal(errorValue)
	}
}
