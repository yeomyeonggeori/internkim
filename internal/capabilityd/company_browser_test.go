package capabilityd

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"image"
	"image/jpeg"
	"image/png"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	browserruntime "github.com/yeomyeonggeori/internkim/internal/browser"
	"github.com/yeomyeonggeori/internkim/internal/browserstation"
	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

const companyBrowserRequesterEmail = "sample@example.com"

const signupPage = `<!doctype html>
<html><head><title>Signup</title></head><body>
<form onsubmit="event.preventDefault(); var received = document.createElement('button'); received.id = 'received'; received.textContent = 'received ' + document.getElementById('name').value + ' ' + document.getElementById('team').value; document.body.appendChild(received);">
<label>Name <input id="name"></label>
<label>Team <select id="team"><option value="sales">Sales</option><option value="support">Support</option></select></label>
<button type="submit">Send</button>
</form></body></html>`

const invoiceTablePage = `<!doctype html>
<html><body><table>
<tr><td>최견본상사</td><td class="amount">120,000</td></tr>
<tr><td>박예시물산</td><td class="amount">300,000</td></tr>
<tr><td>최견본상사</td><td class="amount">45,000</td></tr>
</table></body></html>`

const signedInPage = `<!doctype html>
<html><body>
<p id="greeting"></p>
<button id="post" onclick="fetch('/posts', {method: 'POST', body: 'hello'}).then(answer => answer.text()).then(text => { document.getElementById('posted').textContent = text })">Post</button>
<p id="posted"></p>
<script>fetch('/session', {method: 'POST'}).then(answer => answer.text()).then(text => { document.getElementById('greeting').textContent = text })</script>
</body></html>`

type headlessBrowser struct {
	command *exec.Cmd
	exited  chan struct{}
}

func (browser *headlessBrowser) Exited() <-chan struct{} {
	return browser.exited
}

func (browser *headlessBrowser) Stop() {
	_ = browser.command.Process.Kill()
	<-browser.exited
}

func TestOneCallFillsAFormSendsItAndReadsWhatThePageShowsAfter(t *testing.T) {
	service := companyBrowserService(t)
	page := servingPage(t, signupPage)

	response := invokeCompanyBrowserTool(t, service, browserActToolName, fmt.Sprintf(`{"commands":[["open",%q],["fill","#name","이샘플"],["select","#team","support"],["press","Enter"],["get","text","#received"]]}`, page.URL))

	if !strings.Contains(response.Content, "[5 of 5]") || !strings.Contains(response.Content, "received 이샘플 support") {
		t.Fatalf("the five commands were not answered one by one: %s", response.Content)
	}
	if strings.Contains(response.Content, "lifecycle") || strings.Contains(response.Content, "behind the current stable release") {
		t.Fatalf("what agent-browser keeps for itself reached the answer: %s", response.Content)
	}
}

func TestEvalReadsEveryRowOfATableInOneCommand(t *testing.T) {
	service := companyBrowserService(t)
	page := servingPage(t, invoiceTablePage)

	response := invokeCompanyBrowserTool(t, service, browserActToolName, fmt.Sprintf(`{"commands":[["open",%q],["eval","[...document.querySelectorAll('tr')].filter(row => row.cells[0].textContent === '최견본상사').reduce((total, row) => total + Number(row.cells[1].textContent.replaceAll(',', '')), 0)"]]}`, page.URL))

	if !strings.Contains(response.Content, `"result":165000`) {
		t.Fatalf("eval did not answer the sum of the rows: %s", response.Content)
	}
}

func TestCompanyBrowserScreenshotReturnsTheRenderedPage(t *testing.T) {
	service := companyBrowserService(t)
	page := servingPage(t, `<!doctype html><body style="margin:0;background:#fff"><div style="width:300px;height:200px;background:#0a0"></div></body>`)
	invokeCompanyBrowserTool(t, service, browserActToolName, fmt.Sprintf(`{"commands":[["open",%q]]}`, page.URL))

	response := invokeCompanyBrowserTool(t, service, browserReadToolName, `{"commands":[["screenshot"]]}`)

	var result commandLinesResult
	if errorValue := json.Unmarshal(response.Result, &result); errorValue != nil || len(result.Attachments) != 1 {
		t.Fatalf("expected one screenshot attachment, got %s (%v)", response.Result, errorValue)
	}
	content, errorValue := base64.StdEncoding.DecodeString(result.Attachments[0].ContentBase64)
	if errorValue != nil || int64(len(content)) != result.Attachments[0].SizeBytes || result.Attachments[0].ContentType != "image/png" {
		t.Fatalf("expected a PNG attachment whose size matches its bytes: %v", errorValue)
	}
	picture, errorValue := png.Decode(bytes.NewReader(content))
	if errorValue != nil {
		t.Fatalf("screenshot is not a PNG: %v", errorValue)
	}
	if !showsMoreThanOneColor(picture) {
		t.Fatal("screenshot is blank: the green block on the white page did not render")
	}

	response = invokeCompanyBrowserTool(t, service, browserReadToolName, `{"commands":[["screenshot","--screenshot-format","jpeg","--screenshot-quality","80"]]}`)

	if errorValue := json.Unmarshal(response.Result, &result); errorValue != nil || len(result.Attachments) != 1 || result.Attachments[0].ContentType != "image/jpeg" || !strings.HasSuffix(result.Attachments[0].Filename, ".jpeg") {
		t.Fatalf("expected one JPEG attachment, got %+v (%v)", result.Attachments, errorValue)
	}
	content, _ = base64.StdEncoding.DecodeString(result.Attachments[0].ContentBase64)
	if _, errorValue := jpeg.Decode(bytes.NewReader(content)); errorValue != nil {
		t.Fatalf("the JPEG screenshot is not a JPEG: %v", errorValue)
	}
}

func TestAPageHoldingCookiesSendsItsOwnRequestsAndReadsTheirAnswers(t *testing.T) {
	service := companyBrowserService(t)
	site := httptest.NewServer(http.HandlerFunc(answerAsTheSignedInSite))
	t.Cleanup(site.Close)

	response := invokeCompanyBrowserTool(t, service, browserActToolName, fmt.Sprintf(`{"commands":[["open",%q],["wait","500"],["get","text","#greeting"],["click","#post"],["wait","500"],["get","text","#posted"]]}`, site.URL))

	for _, answered := range []string{"/session answered 이샘플", "/posts answered 이샘플"} {
		if !strings.Contains(response.Content, answered) {
			t.Fatalf("the page never read %q: %s", answered, response.Content)
		}
	}
}

func answerAsTheSignedInSite(writer http.ResponseWriter, request *http.Request) {
	writer.Header().Set("Content-Type", "text/html; charset=utf-8")
	if request.Method != http.MethodPost {
		http.SetCookie(writer, &http.Cookie{Name: "session", Value: "signed-in", Path: "/"})
		_, _ = writer.Write([]byte(signedInPage))
		return
	}
	if cookie, errorValue := request.Cookie("session"); errorValue != nil || cookie.Value != "signed-in" {
		http.Error(writer, "nobody is signed in", http.StatusUnauthorized)
		return
	}
	fmt.Fprintf(writer, "%s answered 이샘플", request.URL.Path)
}

func TestASignInChangesTheCookieJarDigestOfItsSiteAlone(t *testing.T) {
	service := companyBrowserService(t)
	site := httptest.NewServer(http.HandlerFunc(answerAsTheSignedInSite))
	t.Cleanup(site.Close)
	blank := servingPage(t, "<!doctype html><p>blank</p>")
	otherSite := strings.Replace(blank.URL, "127.0.0.1", "localhost", 1)
	invokeCompanyBrowserTool(t, service, browserActToolName, fmt.Sprintf(`{"commands":[["open",%q]]}`, otherSite))
	signedOut, otherBefore := cookieJarDigestOf(t, service, site.URL), cookieJarDigestOf(t, service, otherSite)

	invokeCompanyBrowserTool(t, service, browserActToolName, fmt.Sprintf(`{"commands":[["open",%q]]}`, site.URL))

	if signedIn := cookieJarDigestOf(t, service, site.URL); signedIn == signedOut || signedIn != cookieJarDigestOf(t, service, site.URL) {
		t.Fatalf("the digest of a site went from %q to %q when it set a cookie", signedOut, signedIn)
	}
	if otherAfter := cookieJarDigestOf(t, service, otherSite); otherAfter != otherBefore {
		t.Fatalf("another site's digest changed from %q to %q", otherBefore, otherAfter)
	}
}

func cookieJarDigestOf(t *testing.T, service Service, address string) string {
	t.Helper()
	answer, errorValue := service.companyStations().Answer(context.Background(), browserstation.Request{Requester: companyBrowserRequesterEmail, Kind: browserstation.KindTakeBack, CookiesOf: address})
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	return answer.Page.CookieDigest
}

func servingPage(t *testing.T, document string) *httptest.Server {
	t.Helper()
	page := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, _ *http.Request) {
		writer.Header().Set("Content-Type", "text/html; charset=utf-8")
		_, _ = writer.Write([]byte(document))
	}))
	t.Cleanup(page.Close)
	return page
}

func showsMoreThanOneColor(picture image.Image) bool {
	bounds := picture.Bounds()
	firstRed, firstGreen, firstBlue, _ := picture.At(bounds.Min.X, bounds.Min.Y).RGBA()
	for y := bounds.Min.Y; y < bounds.Max.Y; y += 8 {
		for x := bounds.Min.X; x < bounds.Max.X; x += 8 {
			red, green, blue, _ := picture.At(x, y).RGBA()
			if red != firstRed || green != firstGreen || blue != firstBlue {
				return true
			}
		}
	}
	return false
}

func companyBrowserService(t *testing.T) Service {
	executablePath, launch := testDeviceBrowser(t)
	agentBrowserPath := firstNonEmpty(os.Getenv("INTERNKIM_AGENT_BROWSER_PATH"), "agent-browser")
	if _, errorValue := exec.LookPath(agentBrowserPath); errorValue != nil {
		t.Skip("agent-browser is not installed")
	}
	browsers := browserruntime.NewDeviceBrowsers(browserruntime.DeviceBrowserSettings{
		ExecutablePath: executablePath,
		StateDirectory: t.TempDir(),
		FirstPort:      freeLocalPort(t),
		Capacity:       1,
		Launch:         launch,
	})
	t.Cleanup(browsers.StopAll)
	service := Service{
		Configuration:   Configuration{AgentBrowserPath: agentBrowserPath},
		DeviceBrowsers:  browsers,
		browserHandoffs: &browserHandoffs{},
	}
	t.Cleanup(func() { closeCompanyBrowserSession(service) })
	return service
}

func launchHeadlessBrowser(ctx context.Context, launch browserruntime.DeviceBrowserLaunch) (browserruntime.RunningDeviceBrowser, error) {
	command := exec.Command(launch.ExecutablePath,
		"--headless",
		"--password-store=basic",
		"--use-mock-keychain",
		"--no-first-run",
		"--remote-debugging-port="+fmt.Sprint(launch.Port),
		"--user-data-dir="+launch.ProfileDirectory,
		"about:blank",
	)
	if errorValue := command.Start(); errorValue != nil {
		return nil, errorValue
	}
	browser := &headlessBrowser{command: command, exited: make(chan struct{})}
	go func() {
		_ = command.Wait()
		close(browser.exited)
	}()
	if errorValue := waitForDevtoolsVersion(ctx, launch.Port); errorValue != nil {
		browser.Stop()
		return nil, errorValue
	}
	return browser, nil
}

func waitForDevtoolsVersion(ctx context.Context, port int) error {
	deadline := time.Now().Add(20 * time.Second)
	versionURL := fmt.Sprintf("http://127.0.0.1:%d/json/version", port)
	for time.Now().Before(deadline) {
		request, _ := http.NewRequestWithContext(ctx, http.MethodGet, versionURL, nil)
		if response, errorValue := http.DefaultClient.Do(request); errorValue == nil {
			response.Body.Close()
			if response.StatusCode == http.StatusOK {
				return nil
			}
		}
		time.Sleep(100 * time.Millisecond)
	}
	return fmt.Errorf("the headless browser on port %d never served the DevTools Protocol", port)
}

func freeLocalPort(t *testing.T) int {
	listener, errorValue := net.Listen("tcp", "127.0.0.1:0")
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	port := listener.Addr().(*net.TCPAddr).Port
	listener.Close()
	return port
}

func invokeCompanyBrowserTool(t *testing.T, service Service, toolName string, input string) capabilities.ToolInvokeResponse {
	t.Helper()
	body := fmt.Sprintf(`{"input":%s,"context":{"requesterEmail":%q}}`, input, companyBrowserRequesterEmail)
	response, errorValue := service.invokeCapabilityTool(context.Background(), toolName, strings.NewReader(body))
	if errorValue != nil {
		t.Fatalf("%s failed: %v", toolName, errorValue)
	}
	if response.Outcome != capabilities.ToolOutcomeSucceeded {
		t.Fatalf("%s did not succeed: %+v", toolName, response)
	}
	return response
}

func closeCompanyBrowserSession(service Service) {
	forgetBrowserSessionOf(service, capabilities.ToolInvokeContext{RequesterEmail: companyBrowserRequesterEmail})
}

func forgetBrowserSessionOf(service Service, requester capabilities.ToolInvokeContext) {
	runtime, errorValue := service.companyStations().RuntimeOf(context.Background(), requester.RequesterEmail)
	if errorValue != nil {
		return
	}
	_ = runtime.CloseSession(context.Background())
	home, errorValue := os.UserHomeDir()
	if errorValue != nil {
		return
	}
	saved, _ := filepath.Glob(filepath.Join(home, ".agent-browser", "sessions", runtime.SessionName+"-*.json"))
	for _, path := range saved {
		_ = os.Remove(path)
	}
}

func testDeviceBrowser(t *testing.T) (string, func(context.Context, browserruntime.DeviceBrowserLaunch) (browserruntime.RunningDeviceBrowser, error)) {
	if moliPath := strings.TrimSpace(os.Getenv("INTERNKIM_TEST_MOLI")); moliPath != "" {
		return moliPath, launchMoliThatReachesLoopback
	}
	if chromiumPath := strings.TrimSpace(os.Getenv("INTERNKIM_TEST_CDP_BROWSER")); chromiumPath != "" {
		return chromiumPath, launchHeadlessBrowser
	}
	t.Skip("INTERNKIM_TEST_MOLI names a moli binary, or INTERNKIM_TEST_CDP_BROWSER a Chromium-family executable to stand in for it")
	return "", nil
}

func launchMoliThatReachesLoopback(ctx context.Context, launch browserruntime.DeviceBrowserLaunch) (browserruntime.RunningDeviceBrowser, error) {
	command := exec.Command(launch.ExecutablePath, "serve",
		"--host", "127.0.0.1", "--port", strconv.Itoa(launch.Port), "--realtime", "--resource",
		"--profile-dir", launch.ProfileDirectory, "--http-cache-dir", launch.CacheDirectory)
	if errorValue := os.MkdirAll(launch.ProfileDirectory, 0o700); errorValue != nil {
		return nil, errorValue
	}
	if errorValue := command.Start(); errorValue != nil {
		return nil, errorValue
	}
	browser := &headlessBrowser{command: command, exited: make(chan struct{})}
	go func() {
		_ = command.Wait()
		close(browser.exited)
	}()
	if errorValue := waitForDevtoolsVersion(ctx, launch.Port); errorValue != nil {
		browser.Stop()
		return nil, errorValue
	}
	return browser, nil
}
