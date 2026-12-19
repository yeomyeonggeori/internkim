package browserstation

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"log"
	"net/http"
	"net/url"
	"time"

	"github.com/coder/websocket"
	"github.com/yeomyeonggeori/internkim/internal/browser"
)

const (
	longestScreenDial    = 15 * time.Second
	largestScreenMessage = 32 << 20
)

var ErrNoBrowserOpen = errors.New("no browser is open for this person")

func (pool Pool) handOver(ctx context.Context, request Request) (Answer, error) {
	pool.Desks.of(request.Requester).handOver(ctx)
	running, errorValue := pool.browserOf(ctx, request.Requester)
	if errorValue != nil {
		return Answer{}, errorValue
	}
	window, errorValue := pool.bringForward(ctx, running)
	if errorValue != nil {
		return Answer{}, errorValue
	}
	page, errorValue := pool.pageIn(ctx, running, "")
	if errorValue != nil {
		return Answer{}, errorValue
	}
	pool.Browsers.HoldUntil(request.Requester, request.HeldUntil)
	page.Windowed = window != nil
	page.Window = window
	return Answer{Page: &page}, nil
}

func (pool Pool) bringForward(ctx context.Context, running browser.DeviceBrowser) (*browser.WindowBounds, error) {
	if !pool.Browsers.ShowsWindows() {
		return nil, nil
	}
	window, errorValue := pool.showWindows(ctx, running)
	if errorValue != nil {
		return nil, fmt.Errorf("the browser window could not be brought forward: %w", errorValue)
	}
	return &window, nil
}

func (pool Pool) takeBack(ctx context.Context, request Request) (Answer, error) {
	pool.Browsers.Release(request.Requester)
	running, errorValue := pool.browserOf(ctx, request.Requester)
	if errorValue != nil {
		return Answer{Page: &Page{}}, errorValue
	}
	page, errorValue := pool.pageIn(ctx, running, request.CookiesOf)
	pool.keepOutOfTheWay(ctx, request.Requester, running)
	return Answer{Page: &page}, errorValue
}

func (pool Pool) pageIn(ctx context.Context, running browser.DeviceBrowser, cookiesOf string) (Page, error) {
	shown, errorValue := pool.shownPage(ctx, running)
	if errorValue != nil {
		return Page{}, errorValue
	}
	digest, errorValue := pool.cookieJarDigest(ctx, running, cmp.Or(cookiesOf, browser.OriginOf(shown.URL)))
	if errorValue != nil {
		log.Printf("tool.browser.cookies_unread: %v; whether the requester's step changed them will not be known", errorValue)
	}
	return Page{URL: shown.URL, SocketURL: shown.SocketURL, CookieDigest: digest}, nil
}

func (pool Pool) shownPage(ctx context.Context, running browser.DeviceBrowser) (browser.ShownPage, error) {
	if pool.ReadShownPage == nil {
		return browser.ReadShownPage(ctx, running)
	}
	return pool.ReadShownPage(ctx, running)
}

func (pool Pool) cookieJarDigest(ctx context.Context, running browser.DeviceBrowser, address string) (string, error) {
	if pool.ReadCookieJarDigest == nil {
		return browser.CookieJarDigest(ctx, running, address)
	}
	return pool.ReadCookieJarDigest(ctx, running, address)
}

func (pool Pool) showScreen(ctx context.Context, request Request) (Answer, error) {
	if address, errorValue := url.Parse(request.ScreenURL); errorValue != nil || (address.Scheme != "wss" && address.Scheme != "ws") {
		return Answer{}, errors.New("a screen is shown at a websocket address, and none was named")
	}
	if !pool.Browsers.IsRunningFor(request.Requester) {
		return Answer{}, ErrNoBrowserOpen
	}
	running, errorValue := pool.browserOf(ctx, request.Requester)
	if errorValue != nil {
		return Answer{}, errorValue
	}
	page, errorValue := pool.pageIn(ctx, running, "")
	if errorValue != nil {
		return Answer{}, errorValue
	}
	dialing, stopDialing := context.WithTimeout(ctx, longestScreenDial)
	defer stopDialing()
	shown, errorValue := dialScreen(dialing, page.SocketURL, running.DevtoolsHeader())
	if errorValue != nil {
		return Answer{}, fmt.Errorf("the page could not be reached to show it: %w", errorValue)
	}
	watching, errorValue := dialScreen(dialing, request.ScreenURL, nil)
	if errorValue != nil {
		_ = shown.CloseNow()
		return Answer{}, fmt.Errorf("the watcher could not be reached: %w", errorValue)
	}
	go carryBetween(shown, watching, pool.Desks.of(request.Requester))
	return Answer{Page: &page}, nil
}

func dialScreen(ctx context.Context, address string, header http.Header) (*websocket.Conn, error) {
	socket, _, errorValue := websocket.Dial(ctx, address, &websocket.DialOptions{HTTPHeader: header})
	if errorValue != nil {
		return nil, errorValue
	}
	socket.SetReadLimit(largestScreenMessage)
	return socket, nil
}

func carryBetween(shown *websocket.Conn, watching *websocket.Conn, desk *desk) {
	carrying, stop := context.WithCancel(context.Background())
	defer stop()
	defer desk.letWatch(&watcher{tell: func(ctx context.Context, message []byte) error {
		return watching.Write(ctx, websocket.MessageText, message)
	}})()
	ended := make(chan error, 2)
	go func() { ended <- carry(carrying, shown, watching) }()
	go func() { ended <- carry(carrying, watching, shown) }()
	log.Printf("tool.browser.screen_closed: %v", <-ended)
	_ = shown.Close(websocket.StatusNormalClosure, "the screen was closed")
	_ = watching.Close(websocket.StatusNormalClosure, "the screen was closed")
}

func carry(ctx context.Context, from *websocket.Conn, to *websocket.Conn) error {
	for {
		kind, message, errorValue := from.Read(ctx)
		if errorValue != nil {
			return errorValue
		}
		if errorValue := to.Write(ctx, kind, message); errorValue != nil {
			return errorValue
		}
	}
}
