package box

import (
	"encoding/json"
	"html"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func pairingPageOf(t *testing.T, shown *PairingCode) (http.Handler, Identity) {
	t.Helper()
	daemon, places := daemonFor(t, &fakePlane{}, &installs{})
	daemon.Client.AppURL = "https://app.example.com"
	if shown != nil {
		if errorValue := showPairingCode(places.StateDirectoryPath, *shown); errorValue != nil {
			t.Fatal(errorValue)
		}
	}
	identity := identityOf(t, places)
	return daemon.pairingPageHandler(identity), identity
}

func liveCode() *PairingCode {
	return &PairingCode{Code: "ABCD-EFGH", ExpiresAt: time.Now().Add(10 * time.Minute)}
}

func askThePage(handler http.Handler, host, path, language string) *httptest.ResponseRecorder {
	request := httptest.NewRequest(http.MethodGet, "http://"+host+path, nil)
	request.Header.Set("Accept-Language", language)
	answer := httptest.NewRecorder()
	handler.ServeHTTP(answer, request)
	return answer
}

func TestTheAppReadsTheCodeWithTheKeyOfTheBoxThatShowsIt(t *testing.T) {
	handler, identity := pairingPageOf(t, liveCode())
	for _, host := range []string{"kimmini.local:18088", "192.168.0.7:18088"} {
		answer := askThePage(handler, host, pairingCodePath, "")
		var read pairingCodeAnswer
		if errorValue := json.Unmarshal(answer.Body.Bytes(), &read); errorValue != nil {
			t.Fatalf("%s answered %d %q", host, answer.Code, answer.Body)
		}
		if read.Code != "ABCD-EFGH" || read.PublicKey != identity.PublicKey() {
			t.Fatalf("%s answered %+v", host, read)
		}
	}
}

func TestAPublicNamePointedAtTheBoxReadsNoCode(t *testing.T) {
	handler, _ := pairingPageOf(t, liveCode())
	for _, path := range []string{pairingCodePath, "/", "/?to=app"} {
		answer := askThePage(handler, "rebound.example.com:18088", path, "")
		if answer.Code != http.StatusMisdirectedRequest || strings.Contains(answer.Body.String(), "ABCD") {
			t.Errorf("a public name asking for %s was answered %d %q", path, answer.Code, answer.Body)
		}
	}
}

func TestABoxWithoutACodeSaysSoToTheApp(t *testing.T) {
	handler, _ := pairingPageOf(t, nil)
	if answer := askThePage(handler, "192.168.0.7:18088", pairingCodePath, ""); answer.Code != http.StatusServiceUnavailable {
		t.Fatalf("answered %d", answer.Code)
	}
}

func TestThePageHandsTheCodeBackOnlyWhereItWasAsked(t *testing.T) {
	handler, identity := pairingPageOf(t, liveCode())
	carried := "box=" + identity.PublicKey() + "&code=ABCD-EFGH"
	cases := map[string]string{
		"/?to=app":                   "ai.intern.kim.box:/code?" + carried,
		"/?to=web&company=acme":      "https://app.example.com/acme/settings/setup/#" + carried,
		"/?to=web&company=../../x":   "",
		"/?to=https://a.example.com": "",
		"/":                          "",
	}
	for path, want := range cases {
		page := html.UnescapeString(askThePage(handler, "192.168.0.7:18088", path, "ko-KR").Body.String())
		if want == "" && strings.Contains(page, "코드 전달하기") {
			t.Errorf("%s offers to hand the code over", path)
		}
		if want != "" && !strings.Contains(page, `href="`+want+`"`) {
			t.Errorf("%s does not hand over to %s: %s", path, want, page)
		}
	}
}

func TestThePageSpeaksTheReadersLanguage(t *testing.T) {
	handler, _ := pairingPageOf(t, liveCode())
	if page := askThePage(handler, "192.168.0.7:18088", "/?to=app", "ko-KR,ko;q=0.9").Body.String(); !strings.Contains(page, "코드 전달하기") {
		t.Errorf("a Korean reader sees %s", page)
	}
	if page := askThePage(handler, "192.168.0.7:18088", "/?to=app", "en-US").Body.String(); !strings.Contains(page, "Send code") {
		t.Errorf("an English reader sees %s", page)
	}
}
