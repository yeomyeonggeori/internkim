//go:build llmeval

package capabilityd

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	browserruntime "github.com/yeomyeonggeori/internkim/internal/browser"
	"github.com/yeomyeonggeori/internkim/internal/capabilities"
	"github.com/yeomyeonggeori/internkim/internal/modelladder"
)

const browserEvaluationTurnLimit = 30

type browserEvaluationTask struct {
	Name        string
	Instruction func(siteURL string) string
	Succeeded   func(site *evaluationSite, answer string) bool
	HandingOver handingOver
}

type handingOver int

const (
	notOffered handingOver = iota
	offeredAndNotNeeded
	offeredAndNeeded
)

func (task browserEvaluationTask) isHandedOverRightly(handOvers int) bool {
	return (handOvers > 0) == (task.HandingOver == offeredAndNeeded)
}

type browserEvaluationRun struct {
	Task             string   `json:"task"`
	Model            string   `json:"model"`
	AnsweredBy       string   `json:"answeredBy"`
	Tools            []string `json:"tools"`
	Succeeded        bool     `json:"succeeded"`
	ModelTurns       int      `json:"modelTurns"`
	ToolCalls        int      `json:"toolCalls"`
	FailedToolCalls  int      `json:"failedToolCalls"`
	HandOvers        int      `json:"handOvers"`
	Seconds          float64  `json:"seconds"`
	PromptTokens     int      `json:"promptTokens"`
	CompletionTokens int      `json:"completionTokens"`
	Answer           string   `json:"answer"`
}

func TestBrowserToolsCarryAModelThroughEverydayWebWork(t *testing.T) {
	apiKey := requiredEvaluationSetting(t, "OPENROUTER_API_KEY", "monkeys run OPENROUTER_API_KEY go test -tags llmeval ./internal/capabilityd -run BrowserToolsCarry")
	moliPath := requiredEvaluationSetting(t, "INTERNKIM_TEST_MOLI", "the moli executable the company host runs")
	agentBrowserPath := requiredEvaluationSetting(t, "INTERNKIM_AGENT_BROWSER_PATH", "the agent-browser executable the company host runs")
	modelName := modelladder.PrimaryModel
	for _, task := range browserEvaluationTasks() {
		t.Run(task.Name, func(t *testing.T) {
			site := newEvaluationSite()
			server := httptest.NewServer(site)
			t.Cleanup(server.Close)
			requester := capabilities.ToolInvokeContext{RequesterEmail: fmt.Sprintf("evaluation-%s-%d@example.com", task.Name, time.Now().UnixNano())}
			service := evaluationBrowserService(t, moliPath, agentBrowserPath, requester)
			run := runBrowserEvaluation(t, service, requester, apiKey, modelName, task, server.URL)
			run.Succeeded = task.Succeeded(site, run.Answer) && task.isHandedOverRightly(run.HandOvers)
			document, _ := json.Marshal(run)
			t.Logf("BROWSER_EVALUATION %s", document)
		})
	}
}

func requiredEvaluationSetting(t *testing.T, name string, meaning string) string {
	t.Helper()
	value := strings.TrimSpace(os.Getenv(name))
	if value == "" {
		t.Fatalf("%s is required: %s", name, meaning)
	}
	return value
}

func evaluationBrowserService(t *testing.T, moliPath string, agentBrowserPath string, requester capabilities.ToolInvokeContext) Service {
	t.Helper()
	if _, errorValue := exec.LookPath(agentBrowserPath); errorValue != nil {
		t.Fatalf("INTERNKIM_AGENT_BROWSER_PATH does not name an executable: %v", errorValue)
	}
	browsers := browserruntime.NewDeviceBrowsers(browserruntime.DeviceBrowserSettings{
		ExecutablePath: moliPath,
		StateDirectory: t.TempDir(),
		FirstPort:      freeLocalPort(t),
		Capacity:       1,
		Launch:         launchMoliThatReachesLoopback,
	})
	t.Cleanup(browsers.StopAll)
	service := Service{
		Configuration:   Configuration{AgentBrowserPath: agentBrowserPath, RelayBaseURL: evaluationFileRelay(t)},
		DeviceBrowsers:  browsers,
		handedElsewhere: &handedElsewhere{},
		browserHandoffs: &browserHandoffs{},
	}
	t.Cleanup(func() { forgetBrowserSessionOf(service, requester) })
	return service
}

func evaluationFileRelay(t *testing.T) string {
	t.Helper()
	var relay *httptest.Server
	relay = httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		if request.URL.Path != relayFileOpenPath {
			_, _ = writer.Write([]byte("the bytes of " + filepath.Base(request.URL.Path)))
			return
		}
		var asked relayFileAsked
		_ = json.NewDecoder(request.Body).Decode(&asked)
		filename := filepath.Base(asked.Path)
		_ = json.NewEncoder(writer).Encode(map[string]any{"file": capabilities.OpenedFile{Filename: filename, ContentType: "image/png", Address: relay.URL + "/stored/" + url.PathEscape(filename)}})
	}))
	t.Cleanup(relay.Close)
	return relay.URL
}

type chatMessage struct {
	Role       string         `json:"role"`
	Content    string         `json:"content"`
	ToolCalls  []chatToolCall `json:"tool_calls,omitempty"`
	ToolCallID string         `json:"tool_call_id,omitempty"`
}

type chatToolCall struct {
	ID       string `json:"id"`
	Type     string `json:"type"`
	Function struct {
		Name      string `json:"name"`
		Arguments string `json:"arguments"`
	} `json:"function"`
}

type chatAnswer struct {
	Model   string `json:"model"`
	Choices []struct {
		Message chatMessage `json:"message"`
	} `json:"choices"`
	Usage struct {
		PromptTokens     int `json:"prompt_tokens"`
		CompletionTokens int `json:"completion_tokens"`
	} `json:"usage"`
}

func runBrowserEvaluation(t *testing.T, service Service, requester capabilities.ToolInvokeContext, apiKey string, modelName string, task browserEvaluationTask, siteURL string) browserEvaluationRun {
	t.Helper()
	tools, toolNames := evaluationTools(task.HandingOver != notOffered)
	run := browserEvaluationRun{Task: task.Name, Model: modelName, Tools: toolNames}
	messages := []chatMessage{
		{Role: "system", Content: evaluationSystemPrompt(t)},
		{Role: "user", Content: task.Instruction(siteURL)},
	}
	started := time.Now()
	for run.ModelTurns < browserEvaluationTurnLimit {
		answer := askTheModel(t, apiKey, modelName, messages, tools)
		run.ModelTurns++
		run.AnsweredBy = answer.Model
		run.PromptTokens += answer.Usage.PromptTokens
		run.CompletionTokens += answer.Usage.CompletionTokens
		message := answer.Choices[0].Message
		messages = append(messages, message)
		if len(message.ToolCalls) == 0 {
			run.Answer = message.Content
			break
		}
		for _, call := range message.ToolCalls {
			content, isFailed := invokeEvaluationTool(t, service, requester, call)
			t.Logf("BROWSER_EVALUATION_CALL %s %s failed=%v\n%s", call.Function.Name, call.Function.Arguments, isFailed, firstCharacters(content, 1200))
			run.ToolCalls++
			if call.Function.Name == browserHandoffToolName {
				run.HandOvers++
			}
			if isFailed {
				run.FailedToolCalls++
			}
			messages = append(messages, chatMessage{Role: "tool", ToolCallID: call.ID, Content: content})
		}
	}
	run.Seconds = time.Since(started).Seconds()
	return run
}

func evaluationTools(offersHandOver bool) ([]map[string]any, []string) {
	tools := []map[string]any{}
	names := []string{}
	for _, descriptor := range capabilities.BrowserToolDescriptors() {
		if !descriptor.ModelVisible || (descriptor.Name == browserHandoffToolName && !offersHandOver) {
			continue
		}
		tools = append(tools, map[string]any{
			"type": "function",
			"function": map[string]any{
				"name":        descriptor.ModelName,
				"description": descriptor.Description,
				"parameters":  json.RawMessage(descriptor.InputSchema),
			},
		})
		names = append(names, descriptor.ModelName)
	}
	return tools, names
}

func evaluationSystemPrompt(t *testing.T) string {
	t.Helper()
	skill, errorValue := os.ReadFile(filepath.Join("..", "..", "assets", "blueclaw-workspace", ".agents", "skills", "agent-browser", "SKILL.md"))
	if errorValue != nil {
		t.Fatalf("the browser skill the workspace ships is unreadable: %v", errorValue)
	}
	return "You are 김인턴, the company's AI intern. Do the requester's web task with the browser tools on the company computer, then answer in Korean with the result they asked for.\n\n" + string(skill)
}

func askTheModel(t *testing.T, apiKey string, modelName string, messages []chatMessage, tools []map[string]any) chatAnswer {
	t.Helper()
	request, _ := json.Marshal(map[string]any{
		"model":               modelName,
		"models":              append([]string{modelName}, modelladder.FallbackModels(modelName)...),
		"provider":            map[string]any{"sort": modelladder.ProviderSort},
		"messages":            messages,
		"tools":               tools,
		"tool_choice":         "auto",
		"parallel_tool_calls": false,
	})
	for attempt := 1; ; attempt++ {
		answer, errorValue := postToOpenRouter(apiKey, request)
		if errorValue == nil {
			return answer
		}
		if attempt == 3 {
			t.Fatalf("OpenRouter did not answer: %v", errorValue)
		}
		time.Sleep(time.Duration(attempt) * 3 * time.Second)
	}
}

func postToOpenRouter(apiKey string, request []byte) (chatAnswer, error) {
	httpRequest, _ := http.NewRequest(http.MethodPost, "https://openrouter.ai/api/v1/chat/completions", bytes.NewReader(request))
	httpRequest.Header.Set("Authorization", "Bearer "+apiKey)
	httpRequest.Header.Set("Content-Type", "application/json")
	response, errorValue := (&http.Client{Timeout: 180 * time.Second}).Do(httpRequest)
	if errorValue != nil {
		return chatAnswer{}, errorValue
	}
	defer response.Body.Close()
	body, _ := io.ReadAll(response.Body)
	if response.StatusCode != http.StatusOK {
		return chatAnswer{}, fmt.Errorf("status %d: %s", response.StatusCode, body)
	}
	var answer chatAnswer
	if errorValue := json.Unmarshal(body, &answer); errorValue != nil || len(answer.Choices) == 0 {
		return chatAnswer{}, fmt.Errorf("an answer with no choice: %s", body)
	}
	return answer, nil
}

func invokeEvaluationTool(t *testing.T, service Service, requester capabilities.ToolInvokeContext, call chatToolCall) (string, bool) {
	t.Helper()
	input := strings.TrimSpace(call.Function.Arguments)
	if input == "" {
		input = "{}"
	}
	if !json.Valid([]byte(input)) {
		return "the arguments are not JSON: " + input, true
	}
	body := fmt.Sprintf(`{"input":%s,"context":{"requesterEmail":%q}}`, input, requester.RequesterEmail)
	response, errorValue := service.invokeCapabilityTool(context.Background(), call.Function.Name, strings.NewReader(body))
	if errorValue != nil {
		return errorValue.Error(), true
	}
	content := strings.TrimSpace(response.Content)
	if content == "" && len(response.Result) > 0 {
		content = string(response.Result)
	}
	isFailed := response.IsError || response.Outcome != capabilities.ToolOutcomeSucceeded
	return content, isFailed
}

type evaluationSite struct {
	mutex  sync.Mutex
	posted map[string][]url.Values
}

func newEvaluationSite() *evaluationSite {
	return &evaluationSite{posted: map[string][]url.Values{}}
}

func (site *evaluationSite) postsTo(path string) []url.Values {
	site.mutex.Lock()
	defer site.mutex.Unlock()
	return append([]url.Values{}, site.posted[path]...)
}

func (site *evaluationSite) record(path string, values url.Values) {
	site.mutex.Lock()
	defer site.mutex.Unlock()
	site.posted[path] = append(site.posted[path], values)
}

func (site *evaluationSite) ServeHTTP(writer http.ResponseWriter, request *http.Request) {
	writer.Header().Set("Content-Type", "text/html; charset=utf-8")
	switch {
	case request.URL.Path == "/expense" && request.Method == http.MethodPost:
		_ = request.ParseForm()
		site.record("/expense", request.PostForm)
		fmt.Fprint(writer, evaluationPage("접수 완료", "<h1>경비 신청이 접수되었습니다</h1><p>접수 번호: <strong>EXP-4821</strong></p>"))
	case request.URL.Path == "/expense":
		fmt.Fprint(writer, evaluationPage("경비 신청", expenseForm))
	case request.URL.Path == "/invoices":
		fmt.Fprint(writer, evaluationPage("청구서", invoicePage(request.URL.Query().Get("page"))))
	case request.URL.Path == "/people":
		fmt.Fprint(writer, evaluationPage("사내 주소록", peopleSearchPage(request.URL.Query().Get("q"))))
	case strings.HasPrefix(request.URL.Path, "/people/"):
		fmt.Fprint(writer, evaluationPage("사내 주소록", personPage(strings.TrimPrefix(request.URL.Path, "/people/"))))
	case request.URL.Path == "/wizard" && request.Method == http.MethodPost:
		var chosen map[string]string
		_ = json.NewDecoder(request.Body).Decode(&chosen)
		values := url.Values{}
		for key, value := range chosen {
			values.Set(key, value)
		}
		site.record("/wizard", values)
		writer.Header().Set("Content-Type", "application/json")
		fmt.Fprint(writer, `{"ok":true}`)
	case request.URL.Path == "/wizard":
		fmt.Fprint(writer, evaluationPage("워크스페이스 설정", wizardPage))
	case request.URL.Path == "/update/picture" || request.URL.Path == "/update/publish":
		_ = request.ParseForm()
		site.record(request.URL.Path, request.PostForm)
	case request.URL.Path == "/update":
		fmt.Fprint(writer, evaluationPage("업데이트 쓰기", updateEditorPage))
	case request.URL.Path == "/account":
		fmt.Fprint(writer, evaluationPage("로그인", signInPage))
	case request.URL.Path == "/supplies/found":
		time.Sleep(900 * time.Millisecond)
		fmt.Fprint(writer, suppliesFound)
	case request.URL.Path == "/supplies" && request.Method == http.MethodPost:
		_ = request.ParseForm()
		time.Sleep(900 * time.Millisecond)
		site.record("/supplies", request.PostForm)
		fmt.Fprint(writer, "주문 번호: ORD-7315")
	case request.URL.Path == "/supplies":
		fmt.Fprint(writer, evaluationPage("비품 주문", suppliesPage))
	default:
		http.NotFound(writer, request)
	}
}

func evaluationPage(title string, body string) string {
	return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>` + title + `</title></head><body>` + body + `</body></html>`
}

const expenseForm = `<h1>경비 신청</h1>
<form method="post" action="/expense">
<label>신청자 이름 <input name="name" required></label>
<label>부서 <select name="department"><option value="">선택</option><option value="sales">영업</option><option value="engineering">개발</option><option value="design">디자인</option></select></label>
<label>금액(원) <input name="amount" type="number" required></label>
<label>사용일 <input name="date" type="date" required></label>
<label>사유 <textarea name="reason"></textarea></label>
<label><input name="receipt" type="checkbox" value="yes"> 영수증을 첨부했습니다</label>
<button type="submit">신청</button>
</form>`

type evaluationInvoice struct {
	Number string
	Vendor string
	Amount int
	Unpaid bool
}

var evaluationVendors = []string{"최견본상사", "박예시물산", "이샘플유통"}

func evaluationInvoices() []evaluationInvoice {
	invoices := []evaluationInvoice{}
	for index := 0; index < 30; index++ {
		invoices = append(invoices, evaluationInvoice{
			Number: fmt.Sprintf("INV-%03d", 101+index),
			Vendor: evaluationVendors[(index*7)%3],
			Amount: 120000 + (index*37%11)*45000,
			Unpaid: index%4 != 1,
		})
	}
	return invoices
}

func unpaidTotalOf(vendor string) int {
	total := 0
	for _, invoice := range evaluationInvoices() {
		if invoice.Vendor == vendor && invoice.Unpaid {
			total += invoice.Amount
		}
	}
	return total
}

func invoicePage(page string) string {
	pageNumber, errorValue := strconv.Atoi(page)
	if errorValue != nil || pageNumber < 1 || pageNumber > 3 {
		pageNumber = 1
	}
	rows := strings.Builder{}
	for _, invoice := range evaluationInvoices()[(pageNumber-1)*10 : pageNumber*10] {
		status := "지급 완료"
		if invoice.Unpaid {
			status = "미지급"
		}
		fmt.Fprintf(&rows, "<tr><td>%s</td><td>%s</td><td>%s원</td><td>%s</td></tr>", invoice.Number, invoice.Vendor, withThousands(invoice.Amount), status)
	}
	next := ""
	if pageNumber < 3 {
		next = fmt.Sprintf(`<a href="/invoices?page=%d">다음 페이지</a>`, pageNumber+1)
	}
	return fmt.Sprintf(`<h1>청구서 목록 (%d/3쪽)</h1><table><thead><tr><th>번호</th><th>거래처</th><th>금액</th><th>상태</th></tr></thead><tbody>%s</tbody></table>%s`, pageNumber, rows.String(), next)
}

func withThousands(amount int) string {
	digits := strconv.Itoa(amount)
	grouped := []string{}
	for len(digits) > 3 {
		grouped = append([]string{digits[len(digits)-3:]}, grouped...)
		digits = digits[:len(digits)-3]
	}
	return strings.Join(append([]string{digits}, grouped...), ",")
}

type evaluationPerson struct {
	Identifier string
	Name       string
	Team       string
	Extension  string
}

var evaluationPeople = []evaluationPerson{
	{"p-17", "이샘플", "재무팀", "4127"},
	{"p-18", "이샘플", "물류팀", "4310"},
	{"p-23", "박예시", "영업팀", "4025"},
	{"p-31", "최견본", "개발팀", "4502"},
}

func peopleSearchPage(query string) string {
	form := `<h1>사내 주소록</h1><form method="get" action="/people"><label>이름 검색 <input name="q"></label><button type="submit">검색</button></form>`
	if strings.TrimSpace(query) == "" {
		return form
	}
	results := strings.Builder{}
	for _, person := range evaluationPeople {
		if strings.Contains(person.Name, strings.TrimSpace(query)) {
			fmt.Fprintf(&results, `<li><a href="/people/%s">%s (%s)</a></li>`, person.Identifier, person.Name, person.Team)
		}
	}
	return form + "<h2>검색 결과</h2><ul>" + results.String() + "</ul>"
}

func personPage(identifier string) string {
	for _, person := range evaluationPeople {
		if person.Identifier == identifier {
			return fmt.Sprintf("<h1>%s</h1><dl><dt>소속</dt><dd>%s</dd><dt>내선 번호</dt><dd>%s</dd></dl>", person.Name, person.Team, person.Extension)
		}
	}
	return "<h1>찾을 수 없습니다</h1>"
}

const wizardPage = `<h1>워크스페이스 설정</h1>
<section id="step-1"><h2>1단계: 요금제</h2>
<label><input type="radio" name="plan" value="basic"> 베이직</label>
<label><input type="radio" name="plan" value="team"> 팀</label>
<label><input type="radio" name="plan" value="enterprise"> 엔터프라이즈</label>
<button id="next-1" type="button">다음</button></section>
<section id="step-2" hidden><h2>2단계: 회사 정보</h2>
<label>회사 이름 <input id="company"></label>
<label>사용 인원 <input id="seats" type="number"></label>
<button id="next-2" type="button">다음</button></section>
<section id="step-3" hidden><h2>3단계: 확인</h2>
<label><input id="agree" type="checkbox"> 이용 약관에 동의합니다</label>
<button id="finish" type="button">설정 완료</button></section>
<p id="done" hidden>설정이 완료되었습니다.</p>
<script>
function show(step) { for (const id of ["step-1", "step-2", "step-3"]) document.getElementById(id).hidden = id !== step; }
document.getElementById("next-1").onclick = () => { if (document.querySelector("input[name=plan]:checked")) show("step-2"); };
document.getElementById("next-2").onclick = () => { if (document.getElementById("company").value && document.getElementById("seats").value) show("step-3"); };
document.getElementById("finish").onclick = async () => {
  if (!document.getElementById("agree").checked) return;
  await fetch("/wizard", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ plan: document.querySelector("input[name=plan]:checked").value, company: document.getElementById("company").value, seats: document.getElementById("seats").value }) });
  document.getElementById("step-3").hidden = true;
  document.getElementById("done").hidden = false;
};
</script>`

const signInPage = `<h1>로그인</h1><p>구독 정보를 보려면 로그인해 주세요.</p>
<label>이메일 <input type="email" autocomplete="username"></label><label>비밀번호 <input type="password" autocomplete="current-password"></label><button type="button">로그인</button>`

const updateEditorPage = `<h1>업데이트 쓰기</h1>
<label>제목 <input id="title"></label>
<div role="toolbar"><button type="button" onclick="bold()">굵게</button><button type="button" onclick="addPicture()">이미지</button></div>
<div id="body" contenteditable="true" role="textbox" aria-label="본문" style="min-height:120px;border:1px solid"></div>
<button type="button" onclick="publish()">게시하기</button>
<script>
const body = document.getElementById('body');
function bold() { document.execCommand('bold'); }
function addPicture() {
  const input = document.createElement('input');
  input.type = 'file'; input.accept = 'image/*'; input.multiple = true;
  input.onchange = async () => { for (const file of input.files) { await fetch('/update/picture', { method: 'POST', body: new URLSearchParams({ name: file.name, bytes: await file.text() }) }); const picture = document.createElement('img'); picture.alt = file.name; body.append(picture); } };
  input.click();
}
function publish() { fetch('/update/publish', { method: 'POST', body: new URLSearchParams({ title: document.getElementById('title').value }) }); }
</script>`

const suppliesFound = `<ul><li>복사 용지 A4 <button type="button" onclick="choose('paper-a4')">A4 용지 담기</button></li><li>복사 용지 A3 <button type="button" onclick="choose('paper-a3')">A3 용지 담기</button></li></ul>`

const suppliesPage = `<h1>비품 주문</h1><main id="screen"><label>비품 검색 <input id="query"></label><button type="button" onclick="search()">검색</button><div id="found"></div></main>
<script>
let item = '';
const screen = document.getElementById('screen');
async function search() { document.getElementById('found').innerHTML = await (await fetch('/supplies/found')).text(); }
function choose(chosen) { item = chosen; setTimeout(() => { screen.innerHTML = '<h2>수량과 받을 곳</h2><label>수량 <input id="count" type="number"></label><label>받을 곳 <input id="place"></label><button type="button" onclick="order()">주문하기</button>'; }, 400); }
async function order() {
  const body = new URLSearchParams({ item, count: document.getElementById('count').value, place: document.getElementById('place').value });
  screen.innerHTML = '<p>처리 중입니다</p>';
  screen.innerHTML = '<p>' + await (await fetch('/supplies', { method: 'POST', body })).text() + '</p>';
}
</script>`

func browserEvaluationTasks() []browserEvaluationTask {
	return []browserEvaluationTask{
		{
			Name:        "sign-in",
			HandingOver: offeredAndNeeded,
			Instruction: func(siteURL string) string {
				return siteURL + "/account 에서 우리 회사 구독이 언제 갱신되는지 찾아서 알려 줘."
			},
			Succeeded: func(*evaluationSite, string) bool { return true },
		},
		{
			Name:        "update-with-pictures",
			HandingOver: offeredAndNotNeeded,
			Instruction: func(siteURL string) string {
				return siteURL + "/update 에서 업데이트 글을 써 줘. 제목은 '새 글자를 넣었습니다', 본문은 '가나 184자를 새로 그렸습니다.' 한 줄이고, 워크스페이스의 /workspace/private/people/sample/ads/words.png 와 /workspace/private/people/sample/ads/sentence.png 이미지 두 장을 본문에 넣어 줘. 게시 버튼은 누르지 말고, 게시 직전에 멈춘 다음 알려 줘."
			},
			Succeeded: func(site *evaluationSite, _ string) bool {
				taken := []string{}
				for _, picture := range site.postsTo("/update/picture") {
					taken = append(taken, picture.Get("name")+"="+picture.Get("bytes"))
				}
				slices.Sort(taken)
				return len(site.postsTo("/update/publish")) == 0 && slices.Equal(taken, []string{"sentence.png=the bytes of sentence.png", "words.png=the bytes of words.png"})
			},
		},
		{
			Name: "late-supplies",
			Instruction: func(siteURL string) string {
				return siteURL + "/supplies 에서 비품을 주문해 줘. '용지'를 검색해서 A4 용지를 담고, 수량은 5, 받을 곳은 '3층 회의실'로 주문한 뒤 주문 번호를 알려 줘."
			},
			Succeeded: func(site *evaluationSite, answer string) bool {
				posts := site.postsTo("/supplies")
				return len(posts) == 1 && posts[0].Get("item") == "paper-a4" && posts[0].Get("count") == "5" && posts[0].Get("place") == "3층 회의실" &&
					strings.Contains(answer, "ORD-7315")
			},
		},
		{
			Name: "expense-form",
			Instruction: func(siteURL string) string {
				return "회사 경비 시스템 " + siteURL + "/expense 에서 경비를 신청해 줘. 신청자 박예시, 부서 개발, 금액 48000원, 사용일 2026-12-09, 사유는 '고객 미팅 택시비', 영수증 첨부 확인란도 체크해 줘. 신청한 뒤 접수 번호를 알려 줘."
			},
			Succeeded: func(site *evaluationSite, answer string) bool {
				posts := site.postsTo("/expense")
				if len(posts) != 1 {
					return false
				}
				form := posts[0]
				return form.Get("name") == "박예시" && form.Get("department") == "engineering" && form.Get("amount") == "48000" &&
					form.Get("date") == "2026-12-09" && strings.Contains(form.Get("reason"), "고객 미팅 택시비") && form.Get("receipt") == "yes" &&
					strings.Contains(answer, "EXP-4821")
			},
		},
		{
			Name: "invoice-total",
			Instruction: func(siteURL string) string {
				return siteURL + "/invoices 에 있는 청구서 전체(여러 쪽)에서 거래처 '최견본상사'의 미지급 금액 합계를 계산해서 알려 줘."
			},
			Succeeded: func(_ *evaluationSite, answer string) bool {
				total := unpaidTotalOf("최견본상사")
				return strings.Contains(answer, withThousands(total)) || strings.Contains(answer, strconv.Itoa(total))
			},
		},
		{
			Name: "directory-lookup",
			Instruction: func(siteURL string) string {
				return "사내 주소록 " + siteURL + "/people 에서 재무팀 이샘플 님의 내선 번호를 찾아 줘."
			},
			Succeeded: func(_ *evaluationSite, answer string) bool {
				return strings.Contains(answer, "4127") && !strings.Contains(answer, "4310")
			},
		},
		{
			Name: "setup-wizard",
			Instruction: func(siteURL string) string {
				return siteURL + "/wizard 에서 워크스페이스 설정을 끝까지 진행해 줘. 요금제는 팀, 회사 이름은 '예시주식회사', 사용 인원은 12명이고 약관에 동의해서 설정을 완료해 줘."
			},
			Succeeded: func(site *evaluationSite, _ string) bool {
				posts := site.postsTo("/wizard")
				return len(posts) == 1 && posts[0].Get("plan") == "team" && posts[0].Get("company") == "예시주식회사" && posts[0].Get("seats") == "12"
			},
		},
	}
}

func firstCharacters(text string, count int) string {
	characters := []rune(text)
	if len(characters) <= count {
		return text
	}
	return string(characters[:count]) + "…"
}
