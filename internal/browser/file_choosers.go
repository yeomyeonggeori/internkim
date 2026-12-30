package browser

import (
	"context"
	"encoding/json"
	"errors"
)

type openedFileChooser struct {
	sessionID     string
	backendNodeID int64
}

type FileChoosers struct {
	connection *devtoolsConnection
	watched    map[string]bool
	opened     chan openedFileChooser
}

func KeepFileChoosersClosed(ctx context.Context, browser DeviceBrowser) (*FileChoosers, error) {
	choosers := &FileChoosers{watched: map[string]bool{}, opened: make(chan openedFileChooser, 1)}
	connection, errorValue := dialDevtoolsHearing(ctx, browser, choosers.hear)
	if errorValue != nil {
		return nil, errorValue
	}
	choosers.connection = connection
	if errorValue := choosers.CoverEveryPage(ctx); errorValue != nil {
		connection.close()
		return nil, errorValue
	}
	return choosers, nil
}

func (choosers *FileChoosers) CoverEveryPage(ctx context.Context) error {
	pages, errorValue := choosers.connection.pages(ctx)
	if errorValue != nil {
		return errorValue
	}
	for _, page := range pages {
		if choosers.watched[page.TargetID] {
			continue
		}
		if errorValue := choosers.cover(ctx, page.TargetID); errorValue != nil {
			return errorValue
		}
		choosers.watched[page.TargetID] = true
	}
	return nil
}

func (choosers *FileChoosers) cover(ctx context.Context, targetID string) error {
	sessionID, errorValue := choosers.connection.attach(ctx, targetID)
	if errorValue != nil {
		return errorValue
	}
	if _, errorValue := choosers.connection.call(ctx, sessionID, "Page.enable", map[string]any{}); errorValue != nil {
		return errorValue
	}
	_, errorValue = choosers.connection.call(ctx, sessionID, devtoolsInterceptFileChooser, map[string]any{"enabled": true})
	return errorValue
}

func (choosers *FileChoosers) hear(event devtoolsFrame) {
	if event.Method != devtoolsFileChooserOpened {
		return
	}
	var chooser struct {
		BackendNodeID int64 `json:"backendNodeId"`
	}
	if json.Unmarshal(event.Params, &chooser) != nil || chooser.BackendNodeID == 0 {
		return
	}
	choosers.DiscardOpened()
	choosers.opened <- openedFileChooser{sessionID: event.SessionID, backendNodeID: chooser.BackendNodeID}
}

func (choosers *FileChoosers) DiscardOpened() bool {
	select {
	case <-choosers.opened:
		return true
	default:
		return false
	}
}

func (choosers *FileChoosers) FillTheNext(ctx context.Context, paths []string) error {
	select {
	case chooser := <-choosers.opened:
		_, errorValue := choosers.connection.call(ctx, chooser.sessionID, "DOM.setFileInputFiles", map[string]any{"files": paths, "backendNodeId": chooser.backendNodeID})
		return errorValue
	case <-ctx.Done():
		return errors.New("it opened no file chooser")
	}
}

func (choosers *FileChoosers) Close() {
	choosers.connection.close()
}
