package browserstation

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/browser"
	"github.com/yeomyeonggeori/internkim/internal/commandline"
	"github.com/yeomyeonggeori/internkim/pkg/capabilityprotocol"
)

const notAnInput = `{"success":false,"data":null,"error":"not_file_input: matched <button>","code":"not_file_input"}`

type recordedChoosers struct {
	opened   bool
	filled   []string
	fillFail error
	isClosed bool
}

func (choosers *recordedChoosers) CoverEveryPage(context.Context) error { return nil }
func (choosers *recordedChoosers) DiscardOpened() bool {
	wasOpened := choosers.opened
	choosers.opened = false
	return wasOpened
}
func (choosers *recordedChoosers) FillTheNext(_ context.Context, paths []string) error {
	choosers.filled = paths
	return choosers.fillFail
}
func (choosers *recordedChoosers) Close() { choosers.isClosed = true }

func filePool(t *testing.T, runner *recordedRunner, choosers *recordedChoosers) Pool {
	t.Helper()
	launch := func(context.Context, browser.DeviceBrowserLaunch) (browser.RunningDeviceBrowser, error) {
		return &recordedDeviceBrowser{record: &stoppingRecord{}, exited: make(chan struct{})}, nil
	}
	return Pool{
		Browsers:               browser.NewDeviceBrowsers(browser.DeviceBrowserSettings{ExecutablePath: "moli", StateDirectory: t.TempDir(), FirstPort: unusedLocalPort(t), Launch: launch}),
		Runner:                 runner,
		Desks:                  &Desks{},
		KeepFileChoosersClosed: func(context.Context, browser.DeviceBrowser) (fileChoosers, error) { return choosers, nil },
	}
}

func carriedFrom(t *testing.T, content string, paths ...string) []capabilityprotocol.OpenedFile {
	t.Helper()
	store := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, _ *http.Request) { _, _ = writer.Write([]byte(content)) }))
	t.Cleanup(store.Close)
	files := []capabilityprotocol.OpenedFile{}
	for _, workspacePath := range paths {
		files = append(files, capabilityprotocol.OpenedFile{Path: workspacePath, Filename: path.Base(workspacePath), Address: store.URL + "/signed"})
	}
	return files
}

func upload(files []capabilityprotocol.OpenedFile, words ...string) Request {
	return Request{Requester: "sample@example.com", Kind: commandline.KindAct, Files: files, Commands: [][]string{append([]string{"upload", "@e3"}, words...)}}
}

func TestACarriedFileIsUploadedFromBesideTheBrowserByItsPathOrItsName(t *testing.T) {
	workspacePath := "/workspace/private/people/person-1/photo.png"
	for _, named := range []string{workspacePath, "photo.png"} {
		runner := &recordedRunner{}
		pool := filePool(t, runner, &recordedChoosers{})
		pool.TakesOnlyCarriedFiles = true

		answer, errorValue := pool.Answer(context.Background(), upload(carriedFrom(t, "a photo", workspacePath), named))

		if errorValue != nil || answer.Run.Failure != "" {
			t.Fatalf("%s answered %+v, %v", named, answer, errorValue)
		}
		placed := runner.ran[0][2]
		if content, _ := os.ReadFile(placed); string(content) != "a photo" || filepath.Base(placed) != "photo.png" {
			t.Fatalf("%s was uploaded from %q, which reads %q", named, placed, content)
		}
	}
}

func TestTheCompanysBrowserUploadsNoFileThatWasNotCarriedToIt(t *testing.T) {
	runner := &recordedRunner{}
	pool := filePool(t, runner, &recordedChoosers{})
	pool.TakesOnlyCarriedFiles = true

	answer, _ := pool.Answer(context.Background(), upload(nil, "/etc/passwd"))

	if !strings.Contains(answer.Run.Failure, "attachments") || len(runner.ran) != 0 {
		t.Fatalf("answered %+v after running %v", answer, runner.ran)
	}
}

func TestTheRequestersOwnBrowserUploadsAFileOfThatComputerWhereItIs(t *testing.T) {
	runner := &recordedRunner{}

	answer, _ := filePool(t, runner, &recordedChoosers{}).Answer(context.Background(), upload(nil, "/Users/sample/photo.png"))

	if answer.Run.Failure != "" || !slices.Equal(runner.ran[0], []string{"upload", "@e3", "/Users/sample/photo.png", "--json"}) {
		t.Fatalf("answered %+v after running %v", answer, runner.ran)
	}
}

func TestTwoCarriedFilesOfOneNameAreNotGuessedBetween(t *testing.T) {
	runner := &recordedRunner{}

	answer, _ := filePool(t, runner, &recordedChoosers{}).Answer(context.Background(), upload(carriedFrom(t, "x", "/workspace/a/photo.png", "/workspace/b/photo.png"), "photo.png"))

	if reason := answer.Run.Interruption; reason == nil || !strings.Contains(reason.Error(), "photo.png") || len(runner.ran) != 0 {
		t.Fatalf("answered %+v after running %v", answer, runner.ran)
	}
}

func TestAFileTheStoreCannotBeReachedForNeverShowsItsSignedAddress(t *testing.T) {
	files := []capabilityprotocol.OpenedFile{{Path: "/workspace/photo.png", Filename: "photo.png", Address: "http://127.0.0.1:1/object/sign/asset?token=secret"}}

	answer, _ := filePool(t, &recordedRunner{}, &recordedChoosers{}).Answer(context.Background(), upload(files, "photo.png"))

	if reason := answer.Run.Interruption; reason == nil || strings.Contains(reason.Error(), "secret") || !strings.Contains(reason.Error(), "photo.png") {
		t.Fatalf("answered %+v", answer)
	}
}

func TestUploadingToAButtonFillsTheFileChooserItOpens(t *testing.T) {
	runner := &recordedRunner{answer: func(arguments []string) string {
		if arguments[0] == "upload" {
			return notAnInput
		}
		return succeeded
	}}
	choosers := &recordedChoosers{}

	answer, _ := filePool(t, runner, choosers).Answer(context.Background(), upload(nil, "/Users/sample/photo.png"))

	if answer.Run.Failure != "" || !slices.Equal(choosers.filled, []string{"/Users/sample/photo.png"}) || !slices.Equal(runner.ran[1], []string{"click", "@e3", "--json"}) {
		t.Fatalf("answered %+v after filling %v and running %v", answer, choosers.filled, runner.ran)
	}
	if output := answer.Run.Output(); !strings.Contains(output, `"uploaded":1`) || !choosers.isClosed {
		t.Fatalf("answered %s, the choosers closed: %t", output, choosers.isClosed)
	}
}

func TestAnElementThatTakesNoFilesFailsAndSaysItWasClicked(t *testing.T) {
	runner := &recordedRunner{answer: func(arguments []string) string {
		if arguments[0] == "upload" {
			return notAnInput
		}
		return succeeded
	}}

	answer, _ := filePool(t, runner, &recordedChoosers{fillFail: errors.New("it opened no file chooser")}).Answer(context.Background(), upload(nil, "/Users/sample/photo.png"))

	if !strings.Contains(answer.Run.Failure, "clicked") || !strings.Contains(answer.Run.Failure, "opened no file chooser") {
		t.Fatalf("answered %+v", answer)
	}
}

func TestAClickThatOpensAFileChooserSaysHowItIsFilled(t *testing.T) {
	choosers := &recordedChoosers{}
	runner := &recordedRunner{answer: func(arguments []string) string {
		choosers.opened = choosers.opened || arguments[0] == "click"
		return succeeded
	}}

	answer, _ := filePool(t, runner, choosers).Answer(context.Background(), Request{Requester: "sample@example.com", Kind: commandline.KindAct, Commands: [][]string{{"click", "@e3"}}})

	if note := answer.Run.Steps[0].Note; !strings.Contains(note, `["upload"`) {
		t.Fatalf("the click notes %q", note)
	}
}
