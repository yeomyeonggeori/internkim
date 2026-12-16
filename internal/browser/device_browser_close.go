package browser

import (
	"context"
)

func closeThroughDevtools(browser DeviceBrowser, exited <-chan struct{}) {
	ctx, cancel := context.WithTimeout(context.Background(), deviceBrowserStopTimeout)
	defer cancel()
	if askBrowserToClose(ctx, browser) != nil {
		return
	}
	select {
	case <-exited:
	case <-ctx.Done():
	}
}

func askBrowserToClose(ctx context.Context, browser DeviceBrowser) error {
	connection, errorValue := dialDevtools(ctx, browser)
	if errorValue != nil {
		return errorValue
	}
	defer connection.close()
	_, _ = connection.call(ctx, "", "Browser.close", map[string]any{})
	return nil
}
