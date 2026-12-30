package browserstation

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"slices"
	"strings"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/browser"
	"github.com/yeomyeonggeori/internkim/internal/commandline"
)

const (
	notAFileInputCode     = "not_file_input"
	longestChooserOpening = 5 * time.Second
	fileChooserOpenedNote = "The page opened its file chooser, which was kept off the screen and left empty. " + `["upload", ref, file], with the ref of the button that opened it, gives it the file.`
)

type fileChoosers interface {
	CoverEveryPage(ctx context.Context) error
	FillTheNext(ctx context.Context, paths []string) error
	DiscardOpened() bool
	Close()
}

type noFileChoosers struct{}

func (noFileChoosers) CoverEveryPage(context.Context) error { return nil }
func (noFileChoosers) FillTheNext(context.Context, []string) error {
	return errors.New("the page's file chooser could not be reached")
}
func (noFileChoosers) DiscardOpened() bool { return false }
func (noFileChoosers) Close()              {}

func (pool Pool) keepFileChoosersClosed(ctx context.Context, request Request, running browser.DeviceBrowser) fileChoosers {
	if request.Kind != commandline.KindAct {
		return noFileChoosers{}
	}
	choosers, errorValue := pool.fileChoosersOf(ctx, running)
	if errorValue != nil {
		log.Printf("tool.browser.file_choosers_unwatched: %v; one the page opens shows on that computer's screen", errorValue)
		return noFileChoosers{}
	}
	return choosers
}

func (pool Pool) fileChoosersOf(ctx context.Context, running browser.DeviceBrowser) (fileChoosers, error) {
	if pool.KeepFileChoosersClosed == nil {
		return browser.KeepFileChoosersClosed(ctx, running)
	}
	return pool.KeepFileChoosersClosed(ctx, running)
}

func (station Station) coverNewPages(ctx context.Context, call commandline.Call) {
	if !call.Acts() {
		return
	}
	if errorValue := station.Choosers.CoverEveryPage(ctx); errorValue != nil {
		log.Printf("tool.browser.file_choosers_unwatched: %v; one a new page opens shows on that computer's screen", errorValue)
	}
}

func (station Station) uploadThroughTheChooser(ctx context.Context, step commandline.Step) commandline.Step {
	files := step.Call.Files()
	if len(files) == 0 || step.Envelope().Code != notAFileInputCode {
		return step
	}
	opener := step.Call.FirstOperand()
	if errorValue := station.fillTheChooserOpenedBy(ctx, opener, files); errorValue != nil {
		step.Note = "It was clicked, as a button that opens a file chooser is, and the files did not go in: " + errorValue.Error()
		return step
	}
	step.Answer.Output = uploadedThroughTheChooser(opener, len(files))
	return step
}

func (station Station) fillTheChooserOpenedBy(ctx context.Context, opener string, files []string) error {
	station.Choosers.DiscardOpened()
	clicked, errorValue := station.Runtime.RunCommandLine(ctx, []string{"click", opener, "--json"})
	if errorValue != nil {
		return fmt.Errorf("the click failed: %w", errorValue)
	}
	if envelope, errorValue := commandline.ReadEnvelope(string(clicked)); errorValue != nil || !envelope.Succeeded() {
		return fmt.Errorf("the click answered %s", clicked)
	}
	opening, stopWaiting := context.WithTimeout(ctx, longestChooserOpening)
	defer stopWaiting()
	return station.Choosers.FillTheNext(opening, files)
}

func uploadedThroughTheChooser(opener string, count int) string {
	envelope, _ := json.Marshal(map[string]any{"success": true, "data": map[string]any{"selector": opener, "uploaded": count, "through": "the file chooser it opened"}})
	return string(envelope)
}

func (station Station) notingAnOpenedChooser(run commandline.Run) commandline.Run {
	if !station.Choosers.DiscardOpened() {
		return run
	}
	for index, step := range slices.Backward(run.Steps) {
		if step.Call.Acts() {
			run.Steps[index].Note = strings.TrimSpace(step.Note + "\n" + fileChooserOpenedNote)
			return run
		}
	}
	return run
}
