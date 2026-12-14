package browserstation

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"log"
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
	page, errorValue := pool.pageOf(ctx, request.Requester, "")
	if errorValue != nil {
		return Answer{}, errorValue
	}
	pool.Browsers.HoldUntil(request.Requester, request.HeldUntil)
	return Answer{Page: &page}, nil
}

func (pool Pool) takeBack(ctx context.Context, request Request) (Answer, error) {
	pool.Browsers.Release(request.Requester)
	page, errorValue := pool.pageOf(ctx, request.Requester, request.CookiesOf)
	return Answer{Page: &page}, errorValue
}

func (pool Pool) pageOf(ctx context.Context, requester string, cookiesOf string) (Page, error) {
	runtime, errorValue := pool.RuntimeOf(ctx, requester)
	if errorValue != nil {
		return Page{}, errorValue
	}
	shown, errorValue := pool.shownPage(ctx, runtime.CDPURL)
	if errorValue != nil {
		return Page{}, errorValue
	}
	digest, errorValue := pool.cookieJarDigest(ctx, runtime.CDPURL, cmp.Or(cookiesOf, browser.OriginOf(shown.URL)))
	if errorValue != nil {
		log.Printf("tool.browser.cookies_unread: %v; whether the requester's step changed them will not be known", errorValue)
	}
	return Page{URL: shown.URL, SocketURL: shown.SocketURL, CookieDigest: digest}, nil
}

func (pool Pool) shownPage(ctx context.Context, devtoolsURL string) (browser.ShownPage, error) {
	if pool.ReadShownPage == nil {
		return browser.ReadShownPage(ctx, devtoolsURL)
	}
	return pool.ReadShownPage(ctx, devtoolsURL)
}

func (pool Pool) cookieJarDigest(ctx context.Context, devtoolsURL string, address string) (string, error) {
	if pool.ReadCookieJarDigest == nil {
		return browser.CookieJarDigest(ctx, devtoolsURL, address)
	}
	return pool.ReadCookieJarDigest(ctx, devtoolsURL, address)
}

func (pool Pool) showScreen(ctx context.Context, request Request) (Answer, error) {
	if address, errorValue := url.Parse(request.ScreenURL); errorValue != nil || (address.Scheme != "wss" && address.Scheme != "ws") {
		return Answer{}, errors.New("a screen is shown at a websocket address, and none was named")
	}
	if !pool.Browsers.IsRunningFor(request.Requester) {
		return Answer{}, ErrNoBrowserOpen
	}
	page, errorValue := pool.pageOf(ctx, request.Requester, "")
	if errorValue != nil {
		return Answer{}, errorValue
	}
	dialing, stopDialing := context.WithTimeout(ctx, longestScreenDial)
	defer stopDialing()
	shown, errorValue := dialScreen(dialing, page.SocketURL)
	if errorValue != nil {
		return Answer{}, fmt.Errorf("the page could not be reached to show it: %w", errorValue)
	}
	watching, errorValue := dialScreen(dialing, request.ScreenURL)
	if errorValue != nil {
		_ = shown.CloseNow()
		return Answer{}, fmt.Errorf("the watcher could not be reached: %w", errorValue)
	}
	go carryBetween(shown, watching, pool.Desks.of(request.Requester))
	return Answer{Page: &page}, nil
}

func dialScreen(ctx context.Context, address string) (*websocket.Conn, error) {
	socket, _, errorValue := websocket.Dial(ctx, address, nil)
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
