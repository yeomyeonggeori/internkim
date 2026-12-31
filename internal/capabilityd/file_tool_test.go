package capabilityd

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

const sampleHome = "/workspace/private/people/member-1"

func aWorkspaceHolding(entries string) *standingIn {
	return answeringPerCall(func(request *http.Request) (int, string) {
		if request.URL.Path == "/files/api/roots" {
			return http.StatusOK, `{"roots":[{"kind":"personal","agentPath":"` + sampleHome + `"}]}`
		}
		return http.StatusOK, `{"entries":[` + entries + `]}`
	})
}

func fileToolAnswer(t *testing.T, service Service, toolName string, input string) capabilities.ToolInvokeResponse {
	t.Helper()
	document := `{"input":` + input + `,"context":{"requesterEmail":"Sample@Example.com"}}`
	answered, errorValue := service.invokeCapabilityTool(context.Background(), toolName, strings.NewReader(document))
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	return answered
}

func listingOf(t *testing.T, answered capabilities.ToolInvokeResponse) fileListResult {
	t.Helper()
	expectSucceeded(t, answered)
	var listed fileListResult
	if errorValue := json.Unmarshal(answered.Result, &listed); errorValue != nil {
		t.Fatal(errorValue)
	}
	return listed
}

func fileNamesOf(files []listedFile) string {
	names := []string{}
	for _, file := range files {
		names = append(names, file.Name)
	}
	return strings.Join(names, " ")
}

func TestFileListPagesThroughAFolderWithoutLosingOrRepeatingAFile(t *testing.T) {
	workspace := aWorkspaceHolding(`{"name":"b.txt","size":1},{"name":"Drafts","isDirectory":true},{"name":"A.txt","size":1},{"name":"a.txt","size":1},{"name":"archive","isDirectory":true}`)
	service := serviceReaching(t, map[gateBackend]*standingIn{admindOverTheSocket: workspace})

	names := []string{}
	cursor := ""
	for {
		page := listingOf(t, fileToolAnswer(t, service, fileListToolName, `{"limit":2`+cursor+`}`))
		if page.TotalCount != 5 || page.FolderPath != sampleHome {
			t.Fatalf("page = %+v", page)
		}
		names = append(names, fileNamesOf(page.Files))
		if page.NextCursor == "" {
			break
		}
		cursor = `,"cursor":"` + page.NextCursor + `"`
	}

	if listed := strings.Join(names, " "); listed != "archive Drafts A.txt a.txt b.txt" {
		t.Fatalf("listed %q", listed)
	}
}

func TestFileListAsksForTheFolderItWasGivenAndNeverForTheHome(t *testing.T) {
	workspace := aWorkspaceHolding("")
	service := serviceReaching(t, map[gateBackend]*standingIn{admindOverTheSocket: workspace})

	listed := listingOf(t, fileToolAnswer(t, service, fileListToolName, `{"folderPath":"/workspace/shared/reports/"}`))

	if listed.FolderPath != "/workspace/shared/reports" || len(listed.Files) != 0 {
		t.Fatalf("listed = %+v", listed)
	}
	if len(workspace.asked) != 1 || workspace.asked[0].Path != "/files/api/list" {
		t.Fatalf("asked = %+v", workspace.asked)
	}
}

func TestAFolderTheKernelKeepsFromTheRequesterIsRefusedAsNotAllowed(t *testing.T) {
	workspace := answeringPerCall(func(*http.Request) (int, string) { return http.StatusForbidden, "permission denied" })
	service := serviceReaching(t, map[gateBackend]*standingIn{admindOverTheSocket: workspace})

	answered := fileToolAnswer(t, service, fileListToolName, `{"folderPath":"/workspace/private/people/colleague"}`)

	if !answered.IsError || answered.ErrorCode != "not_allowed" || !strings.Contains(answered.Message, "permission denied") {
		t.Fatalf("answered = %+v", answered)
	}
}

func TestACursorNobodyGaveIsRefused(t *testing.T) {
	service := serviceReaching(t, map[gateBackend]*standingIn{admindOverTheSocket: aWorkspaceHolding("")})

	answered := fileToolAnswer(t, service, fileListToolName, `{"cursor":"page 2"}`)

	if !answered.IsError || answered.ErrorCode != "invalid_input" {
		t.Fatalf("answered = %+v", answered)
	}
}

func TestAFileStillBeingCopiedSaysHowFarItGotAndGivesNoAddress(t *testing.T) {
	relay := answering(`{"transfer":{"state":"pending","copiedBytes":6,"totalBytes":12}}`)
	service := serviceReaching(t, map[gateBackend]*standingIn{relayOverHTTP: relay})

	downloaded := fileToolAnswer(t, service, fileDownloadToolName, `{"path":"`+sampleHome+`/영상.mov"}`)
	added := fileToolAnswer(t, service, fileAddToolName, `{"attachments":["company-1/person/member-1/upload/file-1"],"folderPath":"`+sampleHome+`"}`)

	if string(downloaded.Result) != `{"fileName":"영상.mov","isReady":false,"sizeBytes":12,"copiedBytes":6}` {
		t.Fatalf("downloaded = %s", downloaded.Result)
	}
	if string(added.Result) != `{"isAdded":false,"sizeBytes":12,"copiedBytes":6}` || len(added.Effects) != 0 {
		t.Fatalf("added = %s with %+v", added.Result, added.Effects)
	}
	if !strings.Contains(relay.asked[0].Body, `"requester":"sample@example.com"`) {
		t.Fatalf("the relay was not told who asked: %s", relay.asked[0].Body)
	}
}

func TestARefusalOfTheRelayReachesTheCallerWithItsKind(t *testing.T) {
	relay := answeringPerCall(func(*http.Request) (int, string) {
		return http.StatusForbidden, `{"error":"permission denied","kind":"not_allowed"}`
	})
	service := serviceReaching(t, map[gateBackend]*standingIn{relayOverHTTP: relay})

	for toolName, input := range map[string]string{
		fileDownloadToolName: `{"path":"/workspace/private/people/colleague/급여.xlsx"}`,
		fileAddToolName:      `{"attachments":["company-1/person/member-1/upload/file-1"],"folderPath":"/workspace/private/people/colleague"}`,
	} {
		if answered := fileToolAnswer(t, service, toolName, input); !answered.IsError || answered.ErrorCode != "not_allowed" {
			t.Fatalf("%s answered %+v", toolName, answered)
		}
	}
}
