package capabilityd

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/admind"
	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

const reportedAuthorKeyForTest = "a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1"

func messageReportedDeleteCall(personHint string) capabilities.ToolInvokeRequest {
	return messageReportedDeleteCallWithAuthorKey(personHint, "")
}

func messageReportedDeleteCallWithAuthorKey(personHint string, authorKey string) capabilities.ToolInvokeRequest {
	input, _ := json.Marshal(messageReportedDeleteInput{ConversationID: "channel-1", MessageID: "event-1", PersonHint: personHint, AuthorKey: authorKey})
	return capabilities.ToolInvokeRequest{
		ToolName: messageReportedDeleteToolName,
		Input:    input,
		Context:  capabilities.ToolInvokeContext{RequesterEmail: "admin@example.com"},
	}
}

func deleteAskedOfTheHost(t *testing.T, deletion *standingIn) reportedMessageDelete {
	t.Helper()
	if len(deletion.asked) != 1 || deletion.asked[0].Path != admindReportedMessageDeletePath {
		t.Fatalf("one reported message is one delete asked of the host, got %+v", deletion.asked)
	}
	var asked reportedMessageDelete
	if errorValue := json.Unmarshal([]byte(deletion.asked[0].Body), &asked); errorValue != nil {
		t.Fatalf("the host was asked something other than a delete: %v", errorValue)
	}
	return asked
}

func TestAReportedMessageIsDeletedAsTheAuthorTheHintResolvesTo(t *testing.T) {
	deletion := answering(`{"channelID":"channel-1","eventID":"event-1","alreadyGone":false}`)
	service := serviceReaching(t, reachingTheDirectoryAndTheWipe(deletion))

	answered, errorValue := service.invokeMessageReportedDeleteTool(context.Background(), messageReportedDeleteCall("staying@example.com"))
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	expectSucceeded(t, answered)
	asked := deleteAskedOfTheHost(t, deletion)
	if asked != (reportedMessageDelete{Email: "staying@example.com", ChannelID: "channel-1", EventID: "event-1"}) {
		t.Fatalf("the host deletes the one message the resolved author wrote, got %+v", asked)
	}
}

func TestAReportedAssistantAnswerIsDeletedWithNoAuthorNamed(t *testing.T) {
	deletion := answering(`{"channelID":"channel-1","eventID":"event-1","alreadyGone":false}`)
	service := serviceReaching(t, reachingTheDirectoryAndTheWipe(deletion))

	answered, errorValue := service.invokeMessageReportedDeleteTool(context.Background(), messageReportedDeleteCall(""))
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	expectSucceeded(t, answered)
	if asked := deleteAskedOfTheHost(t, deletion); asked.Email != "" {
		t.Fatalf("an answer the assistant wrote names no member, got %+v", asked)
	}
}

func TestAReportedMessageByAnAmbiguousNameIsNotDeleted(t *testing.T) {
	deletion := answering(`{}`)
	service := serviceReaching(t, reachingTheDirectoryAndTheWipe(deletion))

	answered, errorValue := service.invokeMessageReportedDeleteTool(context.Background(), messageReportedDeleteCall("박예시"))
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	if !answered.IsError || len(deletion.asked) != 0 {
		t.Fatalf("nothing is deleted while it is unclear who wrote the message, got %+v and %+v", answered, deletion.asked)
	}
}

func TestTheHostsRefusalToDeleteAReportedMessageReachesTheCaller(t *testing.T) {
	refusing := answeringPerCall(func(*http.Request) (int, string) { return http.StatusForbidden, "admin access required" })
	service := serviceReaching(t, reachingTheDirectoryAndTheWipe(refusing))

	answered, errorValue := service.invokeMessageReportedDeleteTool(context.Background(), messageReportedDeleteCall("이샘플"))
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	if !answered.IsError || !strings.Contains(answered.Message, "admin access required") {
		t.Fatalf("the host decides who may delete, and its answer is the caller's, got %+v", answered)
	}
}

func TestAReportedMessageIsDeletedAsTheResolvedAuthorWithTheAuthorKeyPassedOn(t *testing.T) {
	deletion := answering(`{"channelID":"channel-1","eventID":"event-1","alreadyGone":false}`)
	service := serviceReaching(t, reachingTheDirectoryAndTheWipe(deletion))

	answered, errorValue := service.invokeMessageReportedDeleteTool(context.Background(),
		messageReportedDeleteCallWithAuthorKey("staying@example.com", reportedAuthorKeyForTest))
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	expectSucceeded(t, answered)
	asked := deleteAskedOfTheHost(t, deletion)
	if asked != (reportedMessageDelete{Email: "staying@example.com", AuthorKey: reportedAuthorKeyForTest, ChannelID: "channel-1", EventID: "event-1"}) {
		t.Fatalf("the host is told who wrote the message and by which key, got %+v", asked)
	}
}

func TestAReportedMessageByAMemberWhoLeftIsDeletedByTheAuthorKeyAlone(t *testing.T) {
	deletion := answering(`{"channelID":"channel-1","eventID":"event-1","alreadyGone":false}`)
	service := serviceReaching(t, reachingTheDirectoryAndTheWipe(deletion))

	answered, errorValue := service.invokeMessageReportedDeleteTool(context.Background(), messageReportedDeleteCallWithAuthorKey("", reportedAuthorKeyForTest))
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	expectSucceeded(t, answered)
	asked := deleteAskedOfTheHost(t, deletion)
	if asked != (reportedMessageDelete{AuthorKey: reportedAuthorKeyForTest, ChannelID: "channel-1", EventID: "event-1"}) {
		t.Fatalf("a member who left is named to the host by key alone, got %+v", asked)
	}
}

func TestAReportedMessageByAnAddressTheDirectoryNoLongerHoldsIsNotDeleted(t *testing.T) {
	deletion := answering(`{}`)
	service := serviceReaching(t, reachingTheDirectoryAndTheWipe(deletion))

	answered, errorValue := service.invokeMessageReportedDeleteTool(context.Background(),
		messageReportedDeleteCallWithAuthorKey("Departed@Example.com", reportedAuthorKeyForTest))
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	if !answered.IsError || len(deletion.asked) != 0 {
		t.Fatalf("a hint the directory does not answer is asked about, never passed on, got %+v and %+v", answered, deletion.asked)
	}
}

func TestAReportedMessageTheHostCanNeverRemoveFailsWithTheHostsCode(t *testing.T) {
	refusals := map[string]struct {
		status int
		reason string
	}{
		"nobody held may delete it":  {http.StatusConflict, "nobody the company holds a key for may delete this message"},
		"not in that conversation":   {http.StatusConflict, "message event-1 is not in conversation channel-1"},
		"written by another author":  {http.StatusConflict, "message event-1 was not written by the author the call names"},
		"no longer held anywhere":    {http.StatusNotFound, "the relay holds no message event-1"},
		"an author key that is none": {http.StatusBadRequest, "authorKey must be 64 hexadecimal characters"},
	}
	for name, refusal := range refusals {
		t.Run(name, func(t *testing.T) {
			body, _ := json.Marshal(map[string]string{"error": refusal.reason, "errorCode": admind.MessageCannotBeRemovedCode})
			refusing := answeringPerCall(func(*http.Request) (int, string) { return refusal.status, string(body) })
			service := serviceReaching(t, reachingTheDirectoryAndTheWipe(refusing))

			answered, errorValue := service.invokeMessageReportedDeleteTool(context.Background(), messageReportedDeleteCallWithAuthorKey("", reportedAuthorKeyForTest))
			if errorValue != nil {
				t.Fatal(errorValue)
			}
			if !answered.IsError || answered.ErrorCode != admind.MessageCannotBeRemovedCode || answered.Retryable {
				t.Fatalf("a removal that can never succeed has to fail with %q and not as retryable, got %+v", admind.MessageCannotBeRemovedCode, answered)
			}
		})
	}
}

func TestATransientRefusalToDeleteAReportedMessageCarriesNoPermanentCode(t *testing.T) {
	refusing := answeringPerCall(func(*http.Request) (int, string) { return http.StatusBadGateway, "the relay did not answer the delete" })
	service := serviceReaching(t, reachingTheDirectoryAndTheWipe(refusing))

	answered, errorValue := service.invokeMessageReportedDeleteTool(context.Background(), messageReportedDeleteCallWithAuthorKey("", reportedAuthorKeyForTest))
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	if !answered.IsError || answered.ErrorCode == admind.MessageCannotBeRemovedCode {
		t.Fatalf("a delete the relay did not answer is worth retrying, got %+v", answered)
	}
}
