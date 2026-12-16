package browserstation

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"
	"github.com/yeomyeonggeori/internkim/internal/browser"
)

func poolShowing(t *testing.T, shownURL string, pageSocketURL string) Pool {
	t.Helper()
	launch := func(context.Context, browser.DeviceBrowserLaunch) (browser.RunningDeviceBrowser, error) {
		return &recordedDeviceBrowser{record: &stoppingRecord{}, exited: make(chan struct{})}, nil
	}
	return Pool{
		Browsers: browser.NewDeviceBrowsers(browser.DeviceBrowserSettings{ExecutablePath: "moli", StateDirectory: t.TempDir(), FirstPort: unusedLocalPort(t), Launch: launch}),
		Runner: &recordedRunner{answer: func([]string) string {
			return `{"success":true,"data":{"url":"` + shownURL + `"}}`
		}},
		ReadShownPage: func(context.Context, browser.DeviceBrowser) (browser.ShownPage, error) {
			return browser.ShownPage{URL: shownURL, SocketURL: pageSocketURL}, nil
		},
		ReadCookieJarDigest: func(_ context.Context, _ browser.DeviceBrowser, address string) (string, error) {
			return "cookies of " + address, nil
		},
	}
}

func socketServer(t *testing.T, serve func(context.Context, *websocket.Conn)) string {
	t.Helper()
	return socketServerHearing(t, make(chan string, 1), serve)
}

func socketServerHearing(t *testing.T, authorization chan<- string, serve func(context.Context, *websocket.Conn)) string {
	t.Helper()
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		select {
		case authorization <- request.Header.Get("Authorization"):
		default:
		}
		socket, errorValue := websocket.Accept(writer, request, nil)
		if errorValue != nil {
			t.Error(errorValue)
			return
		}
		serve(request.Context(), socket)
	}))
	t.Cleanup(server.Close)
	return "ws" + strings.TrimPrefix(server.URL, "http")
}

func TestAShownScreenCarriesTheWatchersCommandsToThePageAndThePagesAnswersBack(t *testing.T) {
	pageHeard, watcherHeard := make(chan string, 1), make(chan string, 1)
	page := socketServerHearing(t, pageHeard, func(ctx context.Context, socket *websocket.Conn) {
		for {
			kind, command, errorValue := socket.Read(ctx)
			if errorValue != nil {
				return
			}
			_ = socket.Write(ctx, kind, append([]byte("answer to "), command...))
		}
	})
	answered := make(chan string, 1)
	watcher := socketServerHearing(t, watcherHeard, func(ctx context.Context, socket *websocket.Conn) {
		_ = socket.Write(ctx, websocket.MessageText, []byte("Page.enable"))
		_, answer, _ := socket.Read(ctx)
		answered <- string(answer)
		_ = socket.Close(websocket.StatusNormalClosure, "")
	})

	pool := poolShowing(t, "https://portal.example.com/login", page)
	if _, errorValue := pool.Answer(context.Background(), Request{Requester: "sample@example.com", Kind: KindShowScreen, ScreenURL: watcher}); !errors.Is(errorValue, ErrNoBrowserOpen) {
		t.Fatalf("showing a browser nobody opened answered %v", errorValue)
	}
	if _, errorValue := pool.RuntimeOf(context.Background(), "sample@example.com"); errorValue != nil {
		t.Fatal(errorValue)
	}

	answer, errorValue := pool.Answer(context.Background(), Request{Requester: "sample@example.com", Kind: KindShowScreen, ScreenURL: watcher})

	if errorValue != nil || answer.Page == nil || answer.Page.URL != "https://portal.example.com/login" {
		t.Fatalf("answered %+v (%v)", answer, errorValue)
	}
	select {
	case received := <-answered:
		if received != "answer to Page.enable" {
			t.Fatalf("the watcher received %q", received)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("the page's answer never reached the watcher")
	}
	token := pool.Browsers.Running()[0].Token
	if heard := <-pageHeard; token == "" || heard != "Bearer "+token {
		t.Fatalf("the page socket was dialed with %q, not the browser's own token", heard)
	}
	if heard := <-watcherHeard; heard != "" {
		t.Fatalf("the watcher was sent %q, a DevTools token that is not its to hold", heard)
	}
}

func TestThePageIsComparedByTheCookiesOfItsOwnOriginBeforeAndAfter(t *testing.T) {
	pool := poolShowing(t, "https://portal.example.com/login?next=1", "ws://127.0.0.1:1/page")

	handedOver, errorValue := pool.Answer(context.Background(), Request{Requester: "sample@example.com", Kind: KindHandOver, HeldUntil: time.Now().Add(time.Minute)})
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	takenBack, errorValue := pool.Answer(context.Background(), Request{Requester: "sample@example.com", Kind: KindTakeBack, CookiesOf: "https://portal.example.com"})

	if errorValue != nil || handedOver.Page.CookieDigest != takenBack.Page.CookieDigest {
		t.Fatalf("handed over with %+v and taken back with %+v (%v)", handedOver.Page, takenBack.Page, errorValue)
	}
}
