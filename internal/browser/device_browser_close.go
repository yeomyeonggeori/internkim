package browser

import (
	"context"
)

func closeThroughDevtools(devtoolsURL string, exited <-chan struct{}) {
	ctx, cancel := context.WithTimeout(context.Background(), deviceBrowserStopTimeout)
	defer cancel()
	if askBrowserToClose(ctx, devtoolsURL) != nil {
		return
	}
	select {
	case <-exited:
	case <-ctx.Done():
	}
}

func askBrowserToClose(ctx context.Context, devtoolsURL string) error {
	socketURL, errorValue := devtoolsBrowserSocketURL(ctx, devtoolsURL)
	if errorValue != nil {
		return errorValue
	}
	connection, errorValue := dialDevtoolsSocket(ctx, socketURL)
	if errorValue != nil {
		return errorValue
	}
	defer connection.close()
	_, _ = connection.call(ctx, "", "Browser.close", map[string]any{})
	return nil
}
