package capabilityd

import (
	"context"
	"net/http"
	"strings"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

const aFactPage = `{"personID":"person-1","layers":[{"scopeType":"person","scopeID":"person-1"},{"scopeType":"circle","scopeID":"finance"},{"scopeType":"workspace"}],"index":{"embeddingModel":"model","current":1,"stale":0},"facts":[{"factID":"fact-1","originID":"origin-1","scopeType":"circle","scopeID":"finance","isStatic":true,"content":"회의는 화요일에 한다","importance":3,"storageStrength":1.5,"createdAt":"2026-12-30T01:00:00Z","triggerPhrases":[]}],"totalCount":1}`

func TestMemoryFactListAsksForOnePageOfTheRequestersMemory(t *testing.T) {
	for input, expected := range map[string]string{
		"": "/memory/api/facts?limit=50",
		`{"scopeType":"circle","limit":10,"cursor":"page-2"}`: "/memory/api/facts?cursor=page-2&limit=10&scopeType=circle",
	} {
		admind := &admindRunsForTest{answers: map[string]string{memoryFactListAdmindPath: aFactPage}}
		answer, errorValue := admind.service(t).invokeMemoryFactListTool(context.Background(), recordRequestOf(memoryFactListToolName, input))
		if errorValue != nil || answer.Outcome != capabilities.ToolOutcomeSucceeded || len(admind.reached) != 1 || admind.reached[0] != expected {
			t.Fatalf("%q reached %v and answered %+v (%v)", input, admind.reached, answer, errorValue)
		}
	}
}

func TestMemoryFactDeleteSaysWhichFactsAreGone(t *testing.T) {
	admind := &admindRunsForTest{answers: map[string]string{memoryFactForgetAdmindPath: `{"forgottenFactIDs":["fact-1"]}`}}
	asked := `{"factIDs":["fact-1","fact-gone"],"reason":"outdated"}`

	answer, errorValue := admind.service(t).invokeMemoryFactDeleteTool(context.Background(), recordRequestOf(memoryFactDeleteToolName, asked))

	if errorValue != nil || string(answer.Result) != `{"factIDs":["fact-1"]}` || admind.bodies[memoryFactForgetAdmindPath] != asked {
		t.Fatalf("the deletion carried %q and answered %+v (%v)", admind.bodies[memoryFactForgetAdmindPath], answer, errorValue)
	}
}

func TestAFactTheRequesterCannotReadIsNotDeleted(t *testing.T) {
	admind := &admindRunsForTest{
		answers: map[string]string{memoryFactForgetAdmindPath: "none of the facts are live and readable by this person"},
		refuses: map[string]int{memoryFactForgetAdmindPath: http.StatusNotFound},
	}

	answer, errorValue := admind.service(t).invokeMemoryFactDeleteTool(context.Background(), recordRequestOf(memoryFactDeleteToolName, `{"factIDs":["fact-of-a-colleague"]}`))

	if errorValue != nil || answer.Outcome != capabilities.ToolOutcomeFailed || !strings.Contains(answer.Message, "readable by this person") {
		t.Fatalf("a colleague's fact answered %+v (%v)", answer, errorValue)
	}
}
