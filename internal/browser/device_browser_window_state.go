package browser

import (
	"context"
	"encoding/json"
	"errors"
	"slices"
	"time"
)

const (
	windowMinimized = "minimized"
	windowNormal    = "normal"
)

const (
	longestWaitForAShownPage = 3 * time.Second
	shownPagePollInterval    = 100 * time.Millisecond
	longestWaitForAWindow    = 3 * time.Second
	windowPollInterval       = 50 * time.Millisecond
)

type browserLevelCaller interface {
	browserCall(ctx context.Context, method string, parameters map[string]any) (json.RawMessage, error)
}

func (multiplexer *devtoolsMultiplexer) browserCall(ctx context.Context, method string, parameters map[string]any) (json.RawMessage, error) {
	return multiplexer.call(ctx, method, parameters)
}

func (connection *devtoolsConnection) browserCall(ctx context.Context, method string, parameters map[string]any) (json.RawMessage, error) {
	return connection.call(ctx, "", method, parameters)
}

func HideWindows(ctx context.Context, browser DeviceBrowser) error {
	connection, errorValue := dialDevtools(ctx, browser)
	if errorValue != nil {
		return errorValue
	}
	defer connection.close()
	return setEveryWindow(ctx, connection, windowMinimized)
}

func ShowWindows(ctx context.Context, browser DeviceBrowser) error {
	connection, errorValue := dialDevtools(ctx, browser)
	if errorValue != nil {
		return errorValue
	}
	defer connection.close()
	if errorValue := setEveryWindow(ctx, connection, windowNormal); errorValue != nil {
		return errorValue
	}
	return bringTheShownPageForward(ctx, connection)
}

func setEveryWindow(ctx context.Context, caller browserLevelCaller, state string) error {
	windows, errorValue := windowsOf(ctx, caller)
	if errorValue != nil {
		return errorValue
	}
	for _, windowID := range windows {
		bounds := map[string]any{"windowId": windowID, "bounds": map[string]any{"windowState": state}}
		if _, errorValue := caller.browserCall(ctx, "Browser.setWindowBounds", bounds); errorValue != nil {
			return errorValue
		}
		waitUntilTheWindowIs(ctx, caller, windowID, state)
	}
	return nil
}

// Chrome 159 on macOS answers a restore before its half-second animation, and macOS ignores a minimize sent during it.
func waitUntilTheWindowIs(ctx context.Context, caller browserLevelCaller, windowID int64, state string) {
	settling, stopWaiting := context.WithTimeout(ctx, longestWaitForAWindow)
	defer stopWaiting()
	for {
		current, errorValue := windowStateOf(settling, caller, windowID)
		if errorValue != nil || current == state || sleepOrDone(settling, windowPollInterval) != nil {
			return
		}
	}
}

func windowStateOf(ctx context.Context, caller browserLevelCaller, windowID int64) (string, error) {
	answer, errorValue := caller.browserCall(ctx, "Browser.getWindowBounds", map[string]any{"windowId": windowID})
	if errorValue != nil {
		return "", errorValue
	}
	var window struct {
		Bounds struct {
			WindowState string `json:"windowState"`
		} `json:"bounds"`
	}
	errorValue = json.Unmarshal(answer, &window)
	return window.Bounds.WindowState, errorValue
}

func windowsOf(ctx context.Context, caller browserLevelCaller) ([]int64, error) {
	pages, errorValue := pagesThrough(ctx, caller)
	if errorValue != nil {
		return nil, errorValue
	}
	windows := []int64{}
	for _, page := range pages {
		answer, errorValue := caller.browserCall(ctx, "Browser.getWindowForTarget", map[string]any{"targetId": page.TargetID})
		if errorValue != nil {
			return nil, errorValue
		}
		var window struct {
			WindowID int64 `json:"windowId"`
		}
		if errorValue := json.Unmarshal(answer, &window); errorValue != nil {
			return nil, errors.New("the device browser named a page's window in a shape it never uses")
		}
		if !slices.Contains(windows, window.WindowID) {
			windows = append(windows, window.WindowID)
		}
	}
	return windows, nil
}

func bringTheShownPageForward(ctx context.Context, connection *devtoolsConnection) error {
	deadline := time.Now().Add(longestWaitForAShownPage)
	for {
		targetID, errorValue := shownPageTarget(ctx, connection)
		if errorValue != nil {
			return errorValue
		}
		if targetID != "" {
			_, errorValue := connection.call(ctx, "", "Target.activateTarget", map[string]any{"targetId": targetID})
			return errorValue
		}
		if time.Now().After(deadline) {
			return errors.New("the device browser shows no page to bring forward")
		}
		if errorValue := sleepOrDone(ctx, shownPagePollInterval); errorValue != nil {
			return errorValue
		}
	}
}

func shownPageTarget(ctx context.Context, connection *devtoolsConnection) (string, error) {
	pages, errorValue := connection.pages(ctx)
	if errorValue != nil {
		return "", errorValue
	}
	for _, page := range pages {
		isShown, errorValue := connection.isShown(ctx, page.TargetID)
		if errorValue != nil {
			return "", errorValue
		}
		if isShown {
			return page.TargetID, nil
		}
	}
	return "", nil
}
