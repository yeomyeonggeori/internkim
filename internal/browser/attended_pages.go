package browser

import (
	"context"
	"encoding/json"
	"errors"
	"time"
)

const longestWaitForAnAttendedPage = time.Second

type openedFileChooser struct {
	sessionID     string
	backendNodeID int64
}

type AttendedPages struct {
	connection *devtoolsConnection
	attended   map[string]bool
	opened     chan openedFileChooser
}

func AttendPages(ctx context.Context, browser DeviceBrowser) (*AttendedPages, error) {
	pages := &AttendedPages{attended: map[string]bool{}, opened: make(chan openedFileChooser, 1)}
	connection, errorValue := dialDevtoolsHearing(ctx, browser, pages.hear)
	if errorValue != nil {
		return nil, errorValue
	}
	pages.connection = connection
	if errorValue := pages.AttendNewPages(ctx); errorValue != nil {
		connection.close()
		return nil, errorValue
	}
	return pages, nil
}

func (pages *AttendedPages) AttendNewPages(ctx context.Context) error {
	open, errorValue := pages.connection.pages(ctx)
	if errorValue != nil {
		return errorValue
	}
	for _, page := range open {
		if pages.attended[page.TargetID] {
			continue
		}
		if errorValue := pages.attend(ctx, page.TargetID); errorValue != nil {
			return errorValue
		}
		pages.attended[page.TargetID] = true
	}
	return nil
}

// Chrome 159 drops Input.dispatchMouseEvent on a page opened while its window is minimized, and answers it as
// delivered five seconds later, unless Emulation.setFocusEmulationEnabled is on for that page.
var whatAttendingAPageAsks = []struct {
	method     string
	parameters map[string]any
}{
	{"Emulation.setFocusEmulationEnabled", map[string]any{"enabled": true}},
	{"Page.enable", map[string]any{}},
	{devtoolsInterceptFileChooser, map[string]any{"enabled": true}},
}

func (pages *AttendedPages) attend(ctx context.Context, targetID string) error {
	sessionID, errorValue := pages.connection.attach(ctx, targetID)
	if errorValue != nil {
		return errorValue
	}
	answering, stopWaiting := context.WithTimeout(ctx, longestWaitForAnAttendedPage)
	defer stopWaiting()
	calls := []devtoolsCall{}
	for _, asked := range whatAttendingAPageAsks {
		sent, errorValue := pages.connection.send(ctx, sessionID, asked.method, asked.parameters)
		if errorValue != nil {
			return errorValue
		}
		calls = append(calls, sent)
	}
	for _, sent := range calls {
		if _, errorValue := sent.result(answering); errorValue != nil && !isStoppedAtADialog(answering, ctx) {
			return errorValue
		}
	}
	return nil
}

func isStoppedAtADialog(answering context.Context, call context.Context) bool {
	return answering.Err() != nil && call.Err() == nil
}

func (pages *AttendedPages) hear(event devtoolsFrame) {
	if event.Method != devtoolsFileChooserOpened {
		return
	}
	var chooser struct {
		BackendNodeID int64 `json:"backendNodeId"`
	}
	if json.Unmarshal(event.Params, &chooser) != nil || chooser.BackendNodeID == 0 {
		return
	}
	pages.DiscardOpenedChooser()
	pages.opened <- openedFileChooser{sessionID: event.SessionID, backendNodeID: chooser.BackendNodeID}
}

func (pages *AttendedPages) DiscardOpenedChooser() bool {
	select {
	case <-pages.opened:
		return true
	default:
		return false
	}
}

func (pages *AttendedPages) FillTheNextChooser(ctx context.Context, paths []string) error {
	select {
	case chooser := <-pages.opened:
		_, errorValue := pages.connection.call(ctx, chooser.sessionID, "DOM.setFileInputFiles", map[string]any{"files": paths, "backendNodeId": chooser.backendNodeID})
		return errorValue
	case <-ctx.Done():
		return errors.New("it opened no file chooser")
	}
}

func (pages *AttendedPages) Close() {
	pages.connection.close()
}
