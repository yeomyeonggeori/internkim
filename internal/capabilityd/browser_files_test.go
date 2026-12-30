package capabilityd

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/browserstation"
	"github.com/yeomyeonggeori/internkim/internal/capabilities"
	"github.com/yeomyeonggeori/internkim/internal/commandline"
)

func serviceWithFilesAndAStation(t *testing.T, recorder *commandLineRecorder, station requestersStation) (Service, *[]browserstation.Request) {
	t.Helper()
	asked := []browserstation.Request{}
	service := serviceBehindARelay(t, recorder, func(writer http.ResponseWriter, request *http.Request) {
		if request.URL.Path == relayFileOpenPath {
			var named relayFileAsked
			_ = json.NewDecoder(request.Body).Decode(&named)
			answerAsTheRelay(t, writer, request.URL.Path, named.Path)
			return
		}
		var posted postedBrowserWork
		_ = json.NewDecoder(request.Body).Decode(&posted)
		asked = append(asked, posted.Work)
		status, answer := station(posted.Work)
		answer.RequestID = posted.Work.RequestID
		body, _ := json.Marshal(answer)
		fmt.Fprintf(writer, `{"requestID":%q,"status":%d,"body":%s}`, posted.RequestID, status, body)
	})
	return service, &asked
}

func TestAWorkspaceFileTravelsToTheRequestersBrowserAsAnAddressTheyMayOpen(t *testing.T) {
	service, asked := serviceWithFilesAndAStation(t, &commandLineRecorder{}, stationThatRan)

	response := invokeBrowser(t, service, browserActToolName, `{"attachments":["/workspace/private/people/kim/photo.png"],"commands":[["upload","@e3","photo.png"]]}`)

	if response.Outcome != capabilities.ToolOutcomeSucceeded || len(*asked) != 1 {
		t.Fatalf("answered %+v after asking %+v", response, *asked)
	}
	if files := (*asked)[0].Files; len(files) != 1 || files[0].Path != "/workspace/private/people/kim/photo.png" || files[0].Address != "http://store.test/signed/photo.png" {
		t.Fatalf("the station was carried %+v", files)
	}
}

func TestAFileTheRequesterMayNotReadStopsTheCallBeforeAnythingRuns(t *testing.T) {
	recorder := &commandLineRecorder{}
	service, asked := serviceWithFilesAndAStation(t, recorder, stationThatRan)

	response := invokeBrowser(t, service, browserActToolName, `{"attachments":["/workspace/private/people/colleague/photo.png"],"commands":[["upload","@e3","photo.png"]]}`)

	if response.Outcome != capabilities.ToolOutcomeFailed || response.ErrorCode != "not_allowed" || !strings.Contains(response.Content, "photo.png") || len(*asked) != 0 || len(recorder.ran) != 0 {
		t.Fatalf("answered %+v after asking %+v and running %v", response, *asked, recorder.commands())
	}
}

func TestACommandTheRequestersAppIsTooOldForSaysTheAppNeedsUpdating(t *testing.T) {
	service, _ := serviceWithFilesAndAStation(t, &commandLineRecorder{}, func(browserstation.Request) (int, browserstation.Answer) {
		return http.StatusOK, browserstation.Answer{Refusal: `"upload" is not a agent-browser command this tool runs`, Run: commandline.Run{}}
	})

	response := invokeBrowser(t, service, browserActToolName, `{"commands":[["upload","@e3","/Users/kim/photo.png"]]}`)

	if response.Outcome != capabilities.ToolOutcomeFailed || !strings.Contains(response.Content, appTooOldForTheCommandMessage) {
		t.Fatalf("answered %+v", response)
	}
}

func TestACommandNeverRunIsRefusedBeforeAnyComputerIsAsked(t *testing.T) {
	recorder := &commandLineRecorder{}
	service, asked := serviceWithFilesAndAStation(t, recorder, stationThatRan)

	response := invokeBrowser(t, service, browserActToolName, `{"commands":[["download","@e3","/tmp/a.pdf"]]}`)

	if response.Outcome != capabilities.ToolOutcomeFailed || !strings.Contains(response.Content, "never run here") || len(*asked) != 0 || len(recorder.ran) != 0 {
		t.Fatalf("answered %+v after asking %+v and running %v", response, *asked, recorder.commands())
	}
}
