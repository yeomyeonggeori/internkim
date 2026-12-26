package capabilityd

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/browserstation"
	"github.com/yeomyeonggeori/internkim/internal/commandline"
)

func serviceWithADesktopStation(t *testing.T, answer func(browserstation.Request) (int, any)) (Service, *[]desktopWork) {
	t.Helper()
	posted := &[]desktopWork{}
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		body, _ := io.ReadAll(request.Body)
		var work desktopWork
		var asked browserstation.Request
		if json.Unmarshal(body, &work) != nil || json.Unmarshal(work.Work, &asked) != nil {
			t.Errorf("the relay was sent %s", body)
		}
		*posted = append(*posted, work)
		status, document := answer(asked)
		written, _ := json.Marshal(document)
		_ = json.NewEncoder(writer).Encode(gatewayAnswer{Status: status, Body: written})
	}))
	t.Cleanup(server.Close)
	tokenPath := filepath.Join(t.TempDir(), "service-token")
	if errorValue := os.WriteFile(tokenPath, []byte("host-service-token\n"), 0o600); errorValue != nil {
		t.Fatal(errorValue)
	}
	return Service{Configuration: Configuration{RelayBaseURL: server.URL, ServiceTokenPath: tokenPath}}, posted
}

func stationAnswering(output string) func(*http.Request) (int, string) {
	return func(request *http.Request) (int, string) {
		var work desktopWork
		var asked browserstation.Request
		_ = json.NewDecoder(request.Body).Decode(&work)
		_ = json.Unmarshal(work.Work, &asked)
		run := commandline.Run{Planned: 1, Steps: []commandline.Step{{Call: commandline.Call{Program: asked.Program, Arguments: asked.Commands[0], Line: asked.Commands[0]}, Answer: commandline.Answer{Output: output}}}}
		body, _ := json.Marshal(browserstation.Answer{RequestID: asked.RequestID, Run: run})
		answered, _ := json.Marshal(gatewayAnswer{Status: http.StatusOK, Body: body})
		return http.StatusOK, string(answered)
	}
}

const twoClicks = `{"commands":[["click","@s8f3k2p9:e1"],["click","@s8f3k2p9:e2"]]}`

func TestADesktopCallReachesTheStationWholeInOneTrip(t *testing.T) {
	service, posted := serviceWithADesktopStation(t, func(asked browserstation.Request) (int, any) {
		if asked.Program != desktopProgram || asked.Kind != commandline.KindAct || !slices.EqualFunc(asked.Commands, [][]string{{"click", "@s8f3k2p9:e1"}, {"click", "@s8f3k2p9:e2"}}, slices.Equal) {
			t.Errorf("the station was asked %+v", asked)
		}
		return http.StatusOK, browserstation.Answer{RequestID: asked.RequestID, Run: commandline.Run{Planned: 2, Steps: []commandline.Step{
			{Call: commandline.Call{Program: desktopProgram, Line: asked.Commands[0]}, Answer: commandline.Answer{Output: clickedEnvelope}},
			{Call: commandline.Call{Program: desktopProgram, Line: asked.Commands[1]}, Answer: commandline.Answer{Output: clickedEnvelope}},
		}, Screen: "the screen after"}}
	})

	response, errorValue := service.invokeDesktopTool(context.Background(), desktopCall(desktopActToolName, "sample@example.com", twoClicks))

	if errorValue != nil || response.IsError || !strings.Contains(response.Content, "[2 of 2]") || !strings.HasSuffix(response.Content, "the screen after") {
		t.Fatalf("answered %+v, %v", response, errorValue)
	}
	if len(*posted) != 1 || (*posted)[0].Needs != desktopStationCapability || (*posted)[0].DesktopOwner != "sample@example.com" || (*posted)[0].IsAside {
		t.Fatalf("the relay was posted %+v", *posted)
	}
}

func TestADesktopCallThatMayHaveRunOrRanNothingIsSaidSoAndNeverRunAgain(t *testing.T) {
	for name, example := range map[string]struct {
		status int
		answer func(browserstation.Request) any
		says   string
	}{
		"the desktop went away": {http.StatusBadGateway, func(browserstation.Request) any { return map[string]string{"error": "gone"} }, errMayHaveRun.Error()},
		"the station ran nothing": {http.StatusOK, func(asked browserstation.Request) any {
			return browserstation.Answer{RequestID: asked.RequestID, Error: "the person has not let internkim use this computer"}
		}, "nothing was done: the person has not let internkim use this computer"},
	} {
		service, posted := serviceWithADesktopStation(t, func(asked browserstation.Request) (int, any) { return example.status, example.answer(asked) })

		response, errorValue := service.invokeDesktopTool(context.Background(), desktopCall(desktopActToolName, "sample@example.com", twoClicks))

		if errorValue != nil || !response.IsError || !strings.Contains(response.Content, example.says) || len(*posted) != 1 {
			t.Errorf("%s: answered %+v, %v after %d trips", name, response, errorValue, len(*posted))
		}
	}
}
