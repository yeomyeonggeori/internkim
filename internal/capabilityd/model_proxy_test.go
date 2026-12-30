package capabilityd

import (
	"bufio"
	"cmp"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/modelladder"
	"github.com/yeomyeonggeori/internkim/internal/modelpayer"
)

const requesterForModelRouteTest = "member1@example.com"

type heardCall struct {
	path           string
	authorization  string
	requesterEmail string
}

type heardCheck struct {
	authorization string
	text          string
}

type modelRouteRig struct {
	route             *httptest.Server
	serviceToken      string
	usesOwnModelKey   atomic.Bool
	refusesForCredits atomic.Bool
	payerFails        atomic.Bool
	payerAsks         atomic.Int32
	failsFirstAsks    atomic.Int32
	releaseStream     chan struct{}
	releasing         sync.Once
	answerCompletion  http.HandlerFunc
	holdCheck         chan struct{}
	heardChecks       chan heardCheck
	companyAnswer     string
	namesNoWebApp     bool

	mutex           sync.Mutex
	heardOpenRouter []heardCall
	heardGateway    []heardCall
}

func aModelRouteRig(t *testing.T, holdsCompanyKey bool, askEvery time.Duration) *modelRouteRig {
	t.Helper()
	return aModelRouteRigRetrying(t, holdsCompanyKey, askEvery, 0, nil)
}

func aModelRouteRigRetrying(t *testing.T, holdsCompanyKey bool, askEvery time.Duration, firstRetry time.Duration, prepare func(*modelRouteRig)) *modelRouteRig {
	t.Helper()
	rig := &modelRouteRig{serviceToken: "service-token", releaseStream: make(chan struct{}), heardChecks: make(chan heardCheck, 16)}
	if prepare != nil {
		prepare(rig)
	}
	directory := t.TempDir()
	companyKeyPath := filepath.Join(directory, "openrouter-key")
	if holdsCompanyKey {
		writeFileForModelReachTest(t, companyKeyPath, "sk-company")
	}
	credentialPath := filepath.Join(directory, "agent-key")
	writeFileForModelReachTest(t, credentialPath, "agent-key")
	serviceTokenPath := filepath.Join(directory, "service-token")
	writeFileForModelReachTest(t, serviceTokenPath, rig.serviceToken)

	openRouter := httptest.NewServer(http.HandlerFunc(rig.answerAsOpenRouter))
	t.Cleanup(openRouter.Close)
	plane := httptest.NewServer(http.HandlerFunc(rig.answerAsThePlane))
	t.Cleanup(plane.Close)
	app := httptest.NewServer(http.HandlerFunc(rig.answerAsTheApp))
	t.Cleanup(app.Close)

	appURL := app.URL
	if rig.namesNoWebApp {
		appURL = ""
	}
	router := modelpayer.NewRouter(modelpayer.Configuration{
		CentralPlaneURL:  plane.URL,
		AppURL:           appURL,
		CompanyKeyPath:   companyKeyPath,
		CredentialPath:   credentialPath,
		OpenRouterOrigin: openRouter.URL,
		AskEvery:         askEvery,
		FirstRetry:       firstRetry,
	})
	ctx, cancel := context.WithCancel(context.Background())
	t.Cleanup(cancel)
	go router.KeepAsking(ctx)
	rig.route = httptest.NewServer(modelRouteHandler(serviceTokenPath, router))
	t.Cleanup(rig.route.Close)
	t.Cleanup(rig.release)
	return rig
}

func (rig *modelRouteRig) release() {
	rig.releasing.Do(func() { close(rig.releaseStream) })
}

func (rig *modelRouteRig) answerAsOpenRouter(writer http.ResponseWriter, request *http.Request) {
	rig.mutex.Lock()
	rig.heardOpenRouter = append(rig.heardOpenRouter, heardCallOf(request))
	rig.mutex.Unlock()
	if request.URL.Path != "/api/v1/chat/completions" {
		writer.Write([]byte(`{"answeredBy":"openrouter"}`))
		return
	}
	if rig.answerCompletion != nil {
		rig.answerCompletion(writer, request)
		return
	}
	writer.Header().Set("Content-Type", "text/event-stream")
	writer.Write([]byte("data: first-from-openrouter\n\n"))
	writer.(http.Flusher).Flush()
	<-rig.releaseStream
	writer.Write([]byte("data: second-from-openrouter\n\n"))
}

func (rig *modelRouteRig) answerAsThePlane(writer http.ResponseWriter, request *http.Request) {
	if request.URL.Path == modelladder.ModelGatewayPayerPath {
		rig.payerAsks.Add(1)
		if rig.payerFails.Load() || rig.payerAsks.Load() <= rig.failsFirstAsks.Load() {
			http.Error(writer, "the plane is having a bad day", http.StatusInternalServerError)
			return
		}
		json.NewEncoder(writer).Encode(map[string]bool{"usesOwnModelKey": rig.usesOwnModelKey.Load()})
		return
	}
	http.NotFound(writer, request)
}

func (rig *modelRouteRig) answerAsTheGateway(writer http.ResponseWriter, request *http.Request) {
	rig.mutex.Lock()
	rig.heardGateway = append(rig.heardGateway, heardCallOf(request))
	rig.mutex.Unlock()
	if request.URL.Path == "/api/v1/chat/completions" && rig.refusesForCredits.Load() {
		http.Error(writer, `{"message":"the company has no credits left"}`, http.StatusPaymentRequired)
		return
	}
	writer.Write([]byte(`{"answeredBy":"gateway"}`))
}

func (rig *modelRouteRig) answerAsTheApp(writer http.ResponseWriter, request *http.Request) {
	if strings.HasPrefix(request.URL.Path, "/api/v1/") || strings.HasPrefix(request.URL.Path, "/api/alpha/") {
		rig.answerAsTheGateway(writer, request)
		return
	}
	if request.URL.Path == "/api/agent/company" {
		writer.Write([]byte(cmp.Or(rig.companyAnswer, `{"company":{"name":"예시 회사","modelRules":[]}}`)))
		return
	}
	var asked struct {
		Text string `json:"text"`
	}
	json.NewDecoder(request.Body).Decode(&asked)
	rig.heardChecks <- heardCheck{authorization: request.Header.Get("Authorization"), text: asked.Text}
	if rig.holdCheck != nil {
		<-rig.holdCheck
	}
	writer.Write([]byte(`{"model":"@cf/cloudflare/clef-flash","probability":0.04}`))
}

func heardCallOf(request *http.Request) heardCall {
	return heardCall{path: request.URL.Path, authorization: request.Header.Get("Authorization"), requesterEmail: request.Header.Get(modelladder.RequesterEmailHeader)}
}

func (rig *modelRouteRig) call(t *testing.T, method string, path string, authorization string) *http.Response {
	t.Helper()
	return rig.callWith(t, method, path, authorization, `{"model":"example/model","stream":true}`)
}

func (rig *modelRouteRig) callWith(t *testing.T, method string, path string, authorization string, body string) *http.Response {
	t.Helper()
	request, errorValue := http.NewRequest(method, rig.route.URL+path, strings.NewReader(body))
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	request.Header.Set("Authorization", authorization)
	request.Header.Set(modelladder.RequesterEmailHeader, requesterForModelRouteTest)
	response, errorValue := http.DefaultClient.Do(request)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	return response
}

func (rig *modelRouteRig) answerTo(t *testing.T, method string, path string) (int, string) {
	t.Helper()
	response := rig.call(t, method, path, "Bearer "+rig.serviceToken)
	defer response.Body.Close()
	body, _ := io.ReadAll(response.Body)
	return response.StatusCode, string(body)
}

func (rig *modelRouteRig) heard() ([]heardCall, []heardCall) {
	rig.mutex.Lock()
	defer rig.mutex.Unlock()
	return append([]heardCall{}, rig.heardOpenRouter...), append([]heardCall{}, rig.heardGateway...)
}

func eventuallyForModelRoute(t *testing.T, what string, condition func() bool) {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for !condition() {
		if time.Now().After(deadline) {
			t.Fatalf("waited five seconds for %s", what)
		}
		time.Sleep(10 * time.Millisecond)
	}
}

func (rig *modelRouteRig) untilTheModelListIsAnsweredBy(t *testing.T, payer string) {
	t.Helper()
	eventuallyForModelRoute(t, "the model list to come from "+payer, func() bool {
		_, body := rig.answerTo(t, http.MethodGet, "/api/v1/models")
		return strings.Contains(body, payer)
	})
}

func TestTheModelRouteFollowsAChangedPayerAndFinishesAnOpenStreamWhereItStarted(t *testing.T) {
	rig := aModelRouteRig(t, true, 20*time.Millisecond)
	rig.usesOwnModelKey.Store(true)
	rig.untilTheModelListIsAnsweredBy(t, "openrouter")

	stream := rig.call(t, http.MethodPost, "/api/v1/chat/completions", "Bearer "+rig.serviceToken)
	defer stream.Body.Close()
	reader := bufio.NewReader(stream.Body)
	firstLine, errorValue := reader.ReadString('\n')
	if errorValue != nil || !strings.Contains(firstLine, "first-from-openrouter") {
		t.Fatalf("the stream's first event must arrive before the stream ends, got %q, %v", firstLine, errorValue)
	}

	rig.usesOwnModelKey.Store(false)
	rig.untilTheModelListIsAnsweredBy(t, "gateway")
	rig.release()
	rest, errorValue := io.ReadAll(reader)
	if errorValue != nil || !strings.Contains(string(rest), "second-from-openrouter") {
		t.Fatalf("a stream open when the payer changed must finish on OpenRouter, got %q, %v", rest, errorValue)
	}

	status, body := rig.answerTo(t, http.MethodPost, "/api/v1/chat/completions")
	if status != http.StatusOK || !strings.Contains(body, "gateway") {
		t.Fatalf("the call after the change must go to the gateway, got %d %s", status, body)
	}
	heardByOpenRouter, heardByGateway := rig.heard()
	for _, call := range heardByOpenRouter {
		if call.requesterEmail != "" || call.authorization != "Bearer sk-company" {
			t.Fatalf("OpenRouter is called with the company key and never told who asked, heard %+v", call)
		}
	}
	for _, call := range heardByGateway {
		if call.requesterEmail != requesterForModelRouteTest || call.authorization != "Bearer agent-key" {
			t.Fatalf("the gateway is called as this computer and told who asked, heard %+v", call)
		}
	}
}

func TestTheModelRoutePassesOnARefusalForCreditsAndAsksWhoPaysAtOnce(t *testing.T) {
	rig := aModelRouteRig(t, false, time.Hour)
	rig.untilTheModelListIsAnsweredBy(t, "gateway")
	asksBefore := rig.payerAsks.Load()

	rig.refusesForCredits.Store(true)
	status, body := rig.answerTo(t, http.MethodPost, "/api/v1/chat/completions")

	if status != http.StatusPaymentRequired || !strings.Contains(body, "no credits left") {
		t.Fatalf("a refusal for credits is the caller's to see, never quietly paid with another key; got %d %s", status, body)
	}
	eventuallyForModelRoute(t, "the plane to be asked again after the refusal", func() bool {
		return rig.payerAsks.Load() > asksBefore
	})
	heardByOpenRouter, _ := rig.heard()
	if len(heardByOpenRouter) != 0 {
		t.Fatalf("OpenRouter was called %d times by a company paying in credits", len(heardByOpenRouter))
	}
}

func TestTheModelRouteSaysWhyWhenThePlaneHasNeverSaidWhoPays(t *testing.T) {
	rig := aModelRouteRig(t, true, time.Hour)
	rig.payerFails.Store(true)
	eventuallyForModelRoute(t, "the first ask to fail", func() bool { return rig.payerAsks.Load() > 0 })

	eventuallyForModelRoute(t, "a 503 naming the plane's answer", func() bool {
		status, body := rig.answerTo(t, http.MethodGet, "/api/v1/models")
		return status == http.StatusServiceUnavailable && strings.Contains(body, "the plane is having a bad day")
	})
}

func TestTheModelRouteSaysWhyWhenItPaysInCreditsAndNamesNoWebApp(t *testing.T) {
	rig := aModelRouteRigRetrying(t, false, time.Hour, 0, func(rig *modelRouteRig) { rig.namesNoWebApp = true })

	eventuallyForModelRoute(t, "a 503 naming the missing web app", func() bool {
		status, body := rig.answerTo(t, http.MethodPost, "/api/v1/chat/completions")
		return status == http.StatusServiceUnavailable && strings.Contains(body, "--central-plane-app-url")
	})
	if _, heardByGateway := rig.heard(); len(heardByGateway) != 0 {
		t.Fatalf("a computer naming no web app reached a gateway %d times", len(heardByGateway))
	}
}

func TestTheModelRouteRefusesACallerWithoutTheServiceToken(t *testing.T) {
	rig := aModelRouteRig(t, false, time.Hour)
	rig.untilTheModelListIsAnsweredBy(t, "gateway")
	for _, authorization := range []string{"", "Bearer agent-key", "Bearer not-the-service-token"} {
		response := rig.call(t, http.MethodGet, "/api/v1/models", authorization)
		response.Body.Close()
		if response.StatusCode != http.StatusUnauthorized {
			t.Fatalf("a caller offering %q got %d", authorization, response.StatusCode)
		}
	}
}

func TestTheModelRouteRetriesSoonWhileItHasNeverHeardWhoPays(t *testing.T) {
	rig := aModelRouteRigRetrying(t, true, time.Hour, 20*time.Millisecond, func(rig *modelRouteRig) {
		rig.failsFirstAsks.Store(1)
		rig.usesOwnModelKey.Store(true)
	})

	rig.untilTheModelListIsAnsweredBy(t, "openrouter")

	if asks := rig.payerAsks.Load(); asks != 2 {
		t.Fatalf("a failed first ask is retried after the first pause, not after the hour-long steady interval; asked %d times", asks)
	}
}

func TestTheModelRouteSendsAPhoneNumberAsATokenAndTheAgentReadsTheNumberBack(t *testing.T) {
	var heardBody string
	rig := aModelRouteRigRetrying(t, true, 20*time.Millisecond, 0, func(rig *modelRouteRig) {
		rig.answerCompletion = func(writer http.ResponseWriter, request *http.Request) {
			body, _ := io.ReadAll(request.Body)
			heardBody = string(body)
			token := regexp.MustCompile(`\{\{phoneNumber:[0-9a-f]+\}\}`).FindString(heardBody)
			writer.Header().Set("Content-Type", "text/event-stream")
			writer.Write([]byte("data: {\"choices\":[{\"index\":0,\"delta\":{\"content\":\"" + token[:9] + "\"}}]}\n\n"))
			writer.Write([]byte("data: {\"choices\":[{\"index\":0,\"delta\":{\"content\":\"" + token[9:] + "로 연락드릴게요\"},\"finish_reason\":\"stop\"}]}\n\ndata: [DONE]\n\n"))
		}
	})
	rig.usesOwnModelKey.Store(true)
	rig.untilTheModelListIsAnsweredBy(t, "openrouter")

	response := rig.callWith(t, http.MethodPost, "/api/v1/chat/completions", "Bearer "+rig.serviceToken,
		`{"model":"example/model","stream":true,"messages":[{"role":"user","content":"제 번호는 010-1234-5678이에요"}]}`)
	defer response.Body.Close()
	answer, _ := io.ReadAll(response.Body)

	if strings.Contains(heardBody, "1234-5678") || !strings.Contains(heardBody, "{{phoneNumber:") {
		t.Fatalf("the provider must hear a token, never the number, heard %s", heardBody)
	}
	if !strings.Contains(string(answer), "010-1234-5678") || strings.Contains(string(answer), "{{phoneNumber:") {
		t.Fatalf("the agent must read the number where the model wrote its token, got %s", answer)
	}
}

func TestTheModelRouteMasksANumberInTheJSONAToolCallCarries(t *testing.T) {
	var heardBody string
	rig := aModelRouteRigRetrying(t, true, 20*time.Millisecond, 0, func(rig *modelRouteRig) {
		rig.answerCompletion = func(writer http.ResponseWriter, request *http.Request) {
			body, _ := io.ReadAll(request.Body)
			heardBody = string(body)
			token := regexp.MustCompile(`\{\{phoneNumber:[0-9a-f]+\}\}`).FindString(heardBody)
			writer.Header().Set("Content-Type", "application/json")
			writer.Write([]byte(`{"choices":[{"message":{"role":"assistant","tool_calls":[{"function":{"name":"contact_save","arguments":"{\"note\":\"이샘플\\n` + token + `\"}"}}]}}]}`))
		}
	})
	rig.usesOwnModelKey.Store(true)
	rig.untilTheModelListIsAnsweredBy(t, "openrouter")

	response := rig.callWith(t, http.MethodPost, "/api/v1/chat/completions", "Bearer "+rig.serviceToken,
		`{"model":"example/model","messages":[{"role":"assistant","tool_calls":[{"id":"call-1","type":"function","function":{"name":"contact_read","arguments":"{\"text\":\"이샘플\\n010-1234-5678\"}"}}]},{"role":"tool","tool_call_id":"call-1","content":"{\"card\":\"이샘플\\t010-1234-5678\"}"}]}`)
	defer response.Body.Close()
	answer, _ := io.ReadAll(response.Body)

	if strings.Contains(heardBody, "1234-5678") || strings.Count(heardBody, "{{phoneNumber:") != 2 {
		t.Fatalf("the provider must hear a token in the call and in its answer, heard %s", heardBody)
	}
	if !strings.Contains(string(answer), `이샘플\\n010-1234-5678\"}`) {
		t.Fatalf("the agent must call the tool with the number, got %s", answer)
	}
}

func TestTheModelRouteSendsWhatACompanyRegexRuleNamesAsATokenAndLeavesJudgedRulesToTheAgent(t *testing.T) {
	var heardBody string
	rig := aModelRouteRigRetrying(t, true, 20*time.Millisecond, 0, func(rig *modelRouteRig) {
		rig.companyAnswer = `{"company":{"name":"예시 회사","modelRules":[{"id":"rule-1","name":"프로젝트 코드","matcher":"regex","pattern":"PRJ-[0-9]{4}","action":"mask"},{"id":"rule-2","name":"계약 금액","matcher":"jev","description":"미공개 계약 금액","action":"block"}]}}`
		rig.answerCompletion = func(writer http.ResponseWriter, request *http.Request) {
			body, _ := io.ReadAll(request.Body)
			heardBody = string(body)
			token := regexp.MustCompile(`\{\{companyRule:[0-9a-f]+\}\}`).FindString(heardBody)
			writer.Write([]byte(`{"choices":[{"message":{"role":"assistant","content":"` + token + ` 일정을 확인했어요"}}]}`))
		}
	})
	rig.usesOwnModelKey.Store(true)
	rig.untilTheModelListIsAnsweredBy(t, "openrouter")

	response := rig.callWith(t, http.MethodPost, "/api/v1/chat/completions", "Bearer "+rig.serviceToken,
		`{"model":"example/model","messages":[{"role":"user","content":"PRJ-2041 미공개 계약 금액 일정 알려줘"}]}`)
	defer response.Body.Close()
	answer, _ := io.ReadAll(response.Body)

	if strings.Contains(heardBody, "PRJ-2041") || !strings.Contains(heardBody, "{{companyRule:") {
		t.Fatalf("the provider must hear a token for what the company rule names, heard %s", heardBody)
	}
	if !strings.Contains(heardBody, "미공개 계약 금액") {
		t.Fatalf("a judged rule is the agent's to apply at intake, so its words must not be masked here, heard %s", heardBody)
	}
	if !strings.Contains(string(answer), "PRJ-2041 일정을 확인했어요") {
		t.Fatalf("the agent must read the value where the model wrote its token, got %s", answer)
	}
}

func TestTheModelRouteHasTheWebAppReadOnlyTheNewestMaskedInputWithoutWaitingForIt(t *testing.T) {
	rig := aModelRouteRigRetrying(t, true, 20*time.Millisecond, 0, func(rig *modelRouteRig) {
		rig.holdCheck = make(chan struct{})
		rig.answerCompletion = func(writer http.ResponseWriter, request *http.Request) {
			writer.Write([]byte(`{"choices":[{"message":{"role":"assistant","content":"확인했습니다"}}]}`))
		}
	})
	t.Cleanup(func() { close(rig.holdCheck) })
	rig.usesOwnModelKey.Store(true)
	rig.untilTheModelListIsAnsweredBy(t, "openrouter")

	response := rig.callWith(t, http.MethodPost, "/api/v1/chat/completions", "Bearer "+rig.serviceToken,
		`{"model":"example/model","messages":[{"role":"user","content":"지난주 회의록 찾아줘"},{"role":"assistant","content":"찾아보겠습니다"},{"role":"tool","content":"박예시 연락처 010-9876-5432"},{"role":"user","content":[{"type":"text","text":"주소도 알려줘"}]}]}`)
	answer, _ := io.ReadAll(response.Body)
	response.Body.Close()
	if !strings.Contains(string(answer), "확인했습니다") {
		t.Fatalf("the model's answer must arrive while the check is still unanswered, got %s", answer)
	}

	select {
	case check := <-rig.heardChecks:
		if check.authorization != "Bearer agent-key" {
			t.Fatalf("the web app is asked as this computer, heard %q", check.authorization)
		}
		if check.text != "박예시 연락처 {{hidden}}\n주소도 알려줘" {
			t.Fatalf("the web app reads only what follows the last answer, each masked value as {{hidden}}; heard %q", check.text)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("the web app was never asked what the masking left")
	}
}
