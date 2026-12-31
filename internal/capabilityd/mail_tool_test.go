package capabilityd

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
	"github.com/yeomyeonggeori/internkim/internal/mail"
	capabilityschema "github.com/yeomyeonggeori/internkim/pkg/capabilityprotocol/jsonschema"
)

func TestMailMessageSendRequiresDescriptorApproval(t *testing.T) {
	service := Service{Configuration: Configuration{AdmindBaseURL: "http://admind.local"}}
	response, errorValue := service.invokeCapabilityTool(context.Background(), "mail_message_send", strings.NewReader(`{"input":{"to":["recipient@example.com"],"subject":"Demo","text":"Hello"}}`))
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	assertCapabilityApprovalRequired(t, response, "mail_message_send")
}

func TestMailMessageSendApprovedContinuationPostsToAdmind(t *testing.T) {
	var requesterEmail string
	var payload map[string]any
	service := Service{
		Configuration: Configuration{AdmindBaseURL: "http://admind.local"},
		HTTPClient: &http.Client{Transport: roundTripFunc(func(request *http.Request) (*http.Response, error) {
			if request.Method != http.MethodPost || request.URL.String() != "http://admind.local/mail/api/messages/send" {
				t.Fatalf("unexpected request %s %s", request.Method, request.URL.String())
			}
			requesterEmail = request.Header.Get("CF-Access-Authenticated-User-Email")
			if errorValue := json.NewDecoder(request.Body).Decode(&payload); errorValue != nil {
				t.Fatal(errorValue)
			}
			return mailToolJSONResponse(`{"sent":true}`), nil
		})},
	}

	result, errorValue := service.invokeMailMessageSend(context.Background(), capabilities.ToolInvokeRequest{
		ToolName: "mail_message_send",
		Input:    []byte(`{"to":["recipient@example.com"],"subject":"Demo","text":"Hello"}`),
		Context: capabilities.ToolInvokeContext{
			RequesterEmail: "Member@Example.com",
			HoldID:         "held-test",
		},
	})
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	if requesterEmail != "member@example.com" {
		t.Fatalf("requesterEmail = %q", requesterEmail)
	}
	if payload["subject"] != "Demo" {
		t.Fatalf("payload = %#v", payload)
	}
	if strings.TrimSpace(string(result)) != `{"sent":true}` {
		t.Fatalf("result = %s", string(result))
	}
}

func TestMailMessageSendNamesItsAttachmentsByTheirPaths(t *testing.T) {
	var sent mail.MessageSendRequest
	service := Service{
		Configuration: Configuration{AdmindBaseURL: "http://admind.local"},
		HTTPClient: &http.Client{Transport: roundTripFunc(func(request *http.Request) (*http.Response, error) {
			if errorValue := json.NewDecoder(request.Body).Decode(&sent); errorValue != nil {
				t.Fatal(errorValue)
			}
			return mailToolJSONResponse(`{"sent":true,"messageID":"sent-1@example.com"}`), nil
		})},
	}
	request := capabilities.ToolInvokeRequest{
		ToolName: "mail_message_send",
		Input:    []byte(`{"to":["recipient@example.com"],"subject":"Report","html":"<p><img src=\"cid:logo.png\"></p>","replyTo":["replies@example.com"],"headers":["In-Reply-To: <earlier@example.com>"],"attachments":["/workspace/private/people/p1/logo.png","/workspace/private/people/p1/report.pdf"]}`),
	}
	if _, errorValue := service.invokeMailMessageSend(context.Background(), request); errorValue != nil {
		t.Fatal(errorValue)
	}
	want := []string{"/workspace/private/people/p1/logo.png", "/workspace/private/people/p1/report.pdf"}
	if fmt.Sprint(sent.Attachments) != fmt.Sprint(want) || sent.ReplyTo[0] != "replies@example.com" || sent.Headers[0] != "In-Reply-To: <earlier@example.com>" {
		t.Fatalf("sent = %+v", sent)
	}
}

func TestMailMessageSendNeedsTextOrHTML(t *testing.T) {
	if _, errorValue := decodeMailMessageSendInput([]byte(`{"to":["recipient@example.com"],"subject":"Only a subject"}`)); errorValue == nil {
		t.Fatal("a send with no body was accepted")
	}
}

func TestMailMessageListForwardsCursorAndRequester(t *testing.T) {
	var requesterEmail string
	var requestPath string
	service := Service{
		Configuration: Configuration{AdmindBaseURL: "http://admind.local"},
		HTTPClient: &http.Client{Transport: roundTripFunc(func(request *http.Request) (*http.Response, error) {
			requesterEmail = request.Header.Get("CF-Access-Authenticated-User-Email")
			requestPath = request.URL.String()
			return mailToolJSONResponse(`{"messages":[],"nextCursor":""}`), nil
		})},
	}

	_, errorValue := service.invokeMailMessageList(context.Background(), capabilities.ToolInvokeRequest{
		ToolName: "mail_message_list",
		Input:    []byte(`{"mailbox":"INBOX","limit":5,"cursor":"cursor-1"}`),
		Context:  capabilities.ToolInvokeContext{RequesterEmail: "Member@Example.com"},
	})
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	if requesterEmail != "member@example.com" {
		t.Fatalf("requesterEmail = %q", requesterEmail)
	}
	if requestPath != "http://admind.local/mail/api/messages?cursor=cursor-1&limit=5&mailbox=INBOX" {
		t.Fatalf("requestPath = %q", requestPath)
	}
}

func TestMailMessageListForwardsUnreadOnly(t *testing.T) {
	var requestPath string
	service := Service{
		Configuration: Configuration{AdmindBaseURL: "http://admind.local"},
		HTTPClient: &http.Client{Transport: roundTripFunc(func(request *http.Request) (*http.Response, error) {
			requestPath = request.URL.String()
			return mailToolJSONResponse(`{"messages":[],"nextCursor":""}`), nil
		})},
	}

	_, errorValue := service.invokeMailMessageList(context.Background(), capabilities.ToolInvokeRequest{
		ToolName: "mail_message_list",
		Input:    []byte(`{"mailbox":"INBOX","unreadOnly":true}`),
	})
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	if requestPath != "http://admind.local/mail/api/messages?limit=20&mailbox=INBOX&unreadOnly=true" {
		t.Fatalf("requestPath = %q", requestPath)
	}
}

func TestMailMessageSearchRequiresQuery(t *testing.T) {
	service := Service{Configuration: Configuration{AdmindBaseURL: "http://admind.local"}}
	_, errorValue := service.invokeMailMessageSearch(context.Background(), capabilities.ToolInvokeRequest{
		ToolName: "mail_message_search",
		Input:    []byte(`{"mailbox":"INBOX"}`),
	})
	if errorValue == nil || !strings.Contains(errorValue.Error(), "query is required") {
		t.Fatalf("expected query error, got %v", errorValue)
	}
}

func TestMailMessageSearchForwardsQueryAndCursor(t *testing.T) {
	var requestPath string
	service := Service{
		Configuration: Configuration{AdmindBaseURL: "http://admind.local"},
		HTTPClient: &http.Client{Transport: roundTripFunc(func(request *http.Request) (*http.Response, error) {
			requestPath = request.URL.String()
			return mailToolJSONResponse(`{"messages":[],"nextCursor":""}`), nil
		})},
	}

	_, errorValue := service.invokeMailMessageSearch(context.Background(), capabilities.ToolInvokeRequest{
		ToolName: "mail_message_search",
		Input:    []byte(`{"mailbox":"INBOX","query":"invoice","limit":5,"cursor":"cursor-1"}`),
	})
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	if requestPath != "http://admind.local/mail/api/messages?cursor=cursor-1&limit=5&mailbox=INBOX&query=invoice" {
		t.Fatalf("requestPath = %q", requestPath)
	}
}

func TestMailPagesRefuseMoreThanFiftyMessages(t *testing.T) {
	pages := map[string]string{"mail_message_list": `{%s}`, "mail_message_search": `{"query":"invoice",%s}`}
	for _, descriptor := range capabilities.MailDescriptors() {
		page, isPage := pages[descriptor.Name]
		if !isPage {
			continue
		}
		if errorValue := capabilityschema.ValidateInput(descriptor.InputSchema, []byte(fmt.Sprintf(page, `"limit":50`))); errorValue != nil {
			t.Fatalf("%s refused a page of 50: %v", descriptor.Name, errorValue)
		}
		if errorValue := capabilityschema.ValidateInput(descriptor.InputSchema, []byte(fmt.Sprintf(page, `"limit":51`))); errorValue == nil {
			t.Fatalf("%s accepted a page of 51", descriptor.Name)
		}
	}
}

func TestMailConnectionStatusUsesAccountEndpoint(t *testing.T) {
	var requesterEmail string
	service := Service{
		Configuration: Configuration{AdmindBaseURL: "http://admind.local"},
		HTTPClient: &http.Client{Transport: roundTripFunc(func(request *http.Request) (*http.Response, error) {
			if request.Method != http.MethodGet || request.URL.String() != "http://admind.local/mail/api/account" {
				t.Fatalf("unexpected request %s %s", request.Method, request.URL.String())
			}
			requesterEmail = request.Header.Get("CF-Access-Authenticated-User-Email")
			return mailToolJSONResponse(`{"configured":true,"email":"member@example.com"}`), nil
		})},
	}

	result, errorValue := service.invokeMailConnectionStatus(context.Background(), capabilities.ToolInvokeRequest{
		ToolName: "mail_connection_status",
		Context:  capabilities.ToolInvokeContext{RequesterEmail: "Member@Example.com"},
	})
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	if requesterEmail != "member@example.com" {
		t.Fatalf("requesterEmail = %q", requesterEmail)
	}
	if !strings.Contains(string(result), `"configured":true`) {
		t.Fatalf("result = %s", string(result))
	}
}

func TestMailConnectionStartReturnsSetupURL(t *testing.T) {
	service := Service{Configuration: Configuration{AdmindBaseURL: "http://admind.local"}}
	result, errorValue := service.invokeMailConnectionStart(context.Background(), capabilities.ToolInvokeRequest{ToolName: "mail_connection_start"})
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	if !strings.Contains(string(result), `"setupURL":"http://admind.local/mail/"`) {
		t.Fatalf("result = %s", string(result))
	}
}

func TestMailAnswersHoldTheirResultContracts(t *testing.T) {
	cases := []struct {
		toolName string
		input    string
		answer   any
	}{
		{toolName: "mail_connection_status", input: `{}`, answer: mail.AccountToResponse(mail.DefaultAccount("member@example.com"))},
		{toolName: "mail_message_list", input: `{"mailbox":"INBOX"}`, answer: mail.MessageListResponse{Messages: []mail.MessageResponse{}}},
		{toolName: "mail_message_list", input: `{"mailbox":"INBOX"}`, answer: mail.MessageListResponse{
			Messages:    []mail.MessageResponse{{UID: 42, Mailbox: "INBOX", Subject: "Invoice", From: "Alice <alice@example.com>", Date: "2026-09-17T09:00:00Z", Preview: "Attached", IsRead: true}},
			NextCursor:  "cursor-2",
			UIDNext:     43,
			UIDValidity: 7,
		}},
		{toolName: "mail_message_search", input: `{"query":"invoice"}`, answer: mail.MessageListResponse{Messages: []mail.MessageResponse{{UID: 42, Mailbox: "INBOX"}}}},
		{toolName: "mail_message_search", input: `{"query":"invoice"}`, answer: mail.MessageListResponse{Messages: []mail.MessageResponse{{UID: 42, Mailbox: "INBOX", HasAttachments: true}}}},
		{toolName: "mail_message_read", input: `{"mailbox":"INBOX","uid":"42"}`, answer: mail.MessageDetailResponse{UID: 42, Mailbox: "INBOX", Body: "Hello", BodyHTML: "<p>Hello</p>"}},
		{toolName: "mail_message_read", input: `{"mailbox":"INBOX","uid":"42"}`, answer: mail.MessageDetailResponse{UID: 42, Mailbox: "INBOX", Body: "Hello", Attachments: []mail.MessageAttachment{
			{PartID: "2", Filename: "report.pdf", ContentType: "application/pdf", Size: 1200},
			{PartID: "1.2", ContentType: "image/png", Size: 300, ContentID: "logo@example.com", IsInline: true},
		}}},
		{toolName: "mail_attachment_read", input: `{"mailbox":"INBOX","messageUID":"42","partID":"2"}`, answer: mail.AttachmentContent{Filename: "report.pdf", ContentType: "application/pdf", Size: 9, ContentBase64: "JVBERi0xLjQK"}},
		{toolName: "mail_message_send", input: `{"to":["recipient@example.com"],"subject":"Demo","text":"Hello"}`, answer: mail.SendResult{Sent: true, MessageID: "sent-1@example.com", AppendedTo: "Sent"}},
		{toolName: "mail_message_mark", input: `{"mailbox":"INBOX","uid":"42","seen":true}`, answer: map[string]any{"marked": true, "uid": "42"}},
		{toolName: "mail_message_move", input: `{"mailbox":"INBOX","uid":"42","targetMailbox":"Archive"}`, answer: map[string]any{"moved": true, "uid": "42"}},
		{toolName: "mail_connection_start", input: `{}`},
	}
	for _, testCase := range cases {
		t.Run(testCase.toolName, func(t *testing.T) {
			answer, errorValue := json.Marshal(testCase.answer)
			if errorValue != nil {
				t.Fatal(errorValue)
			}
			service := Service{
				Configuration: Configuration{AdmindBaseURL: "http://admind.local"},
				HTTPClient: &http.Client{Transport: roundTripFunc(func(request *http.Request) (*http.Response, error) {
					return mailToolJSONResponse(string(answer)), nil
				})},
			}
			response, errorValue := service.invokeMailTool(context.Background(), capabilities.ToolInvokeRequest{
				ToolName: testCase.toolName,
				Input:    []byte(testCase.input),
			})
			if errorValue != nil {
				t.Fatal(errorValue)
			}
			if response.Outcome != capabilities.ToolOutcomeSucceeded {
				t.Fatalf("response = %+v", response)
			}
		})
	}
}

func mailToolJSONResponse(document string) *http.Response {
	return &http.Response{
		StatusCode: http.StatusOK,
		Header:     http.Header{"Content-Type": []string{"application/json"}},
		Body:       io.NopCloser(strings.NewReader(document)),
	}
}

func TestAMailPartTheMessageDoesNotListIsNotAskedFor(t *testing.T) {
	relay := answering(`{}`)
	service := serviceReaching(t, map[gateBackend]*standingIn{
		admindOverHTTP: answering(`{"uid":42,"attachments":[{"partID":"2","filename":"견적서.pdf"}]}`),
		relayOverHTTP:  relay,
	})

	answered := fileToolAnswer(t, service, mailAttachmentDownloadToolName, `{"mailbox":"INBOX","messageUID":"42","partID":"3"}`)

	if !answered.IsError || answered.ErrorCode != "not_found" || len(relay.asked) != 0 {
		t.Fatalf("answered = %+v after asking %+v", answered, relay.asked)
	}
}

func TestMailConnectionStatusSignsInOnlyWhenAsked(t *testing.T) {
	configured := `{"email":"sample@example.com","fromAddress":"","displayName":"","imapHost":"","imapPort":993,"imapSecurity":"","imapUsername":"","smtpHost":"","smtpPort":587,"smtpSecurity":"","smtpUsername":"","defaultMailbox":"INBOX","sentMailbox":"Sent","isConfigured":true,"hasIMAPPassword":true,"hasSMTPPassword":true}`
	cases := []struct {
		name       string
		account    string
		input      string
		testStatus int
		holds      string
		asks       int
	}{
		{"unasked", configured, `{}`, http.StatusOK, `"isConfigured":true`, 1},
		{"let in", configured, `{"checkSignIn":true}`, http.StatusOK, `"canSignIn":true`, 2},
		{"refused", configured, `{"checkSignIn":true}`, http.StatusBadGateway, `"signInFailure":"imap connection failed: login refused"`, 2},
		{"not connected", strings.Replace(configured, `"isConfigured":true`, `"isConfigured":false`, 1), `{"checkSignIn":true}`, http.StatusOK, `"canSignIn":false`, 1},
	}
	for _, testCase := range cases {
		t.Run(testCase.name, func(t *testing.T) {
			admind := answeringPerCall(func(request *http.Request) (int, string) {
				if request.URL.Path != "/mail/api/account/test" {
					return http.StatusOK, testCase.account
				}
				if testCase.testStatus != http.StatusOK {
					return testCase.testStatus, "imap connection failed: login refused"
				}
				return http.StatusOK, `{"ok":true}`
			})
			service := serviceReaching(t, map[gateBackend]*standingIn{admindOverHTTP: admind})

			answered := fileToolAnswer(t, service, "mail_connection_status", testCase.input)

			expectSucceeded(t, answered)
			expectResultHolds(t, answered, testCase.holds)
			if len(admind.asked) != testCase.asks {
				t.Fatalf("asked = %+v", admind.asked)
			}
			if testCase.name == "unasked" && strings.Contains(string(answered.Result), "canSignIn") {
				t.Fatalf("answered = %s", answered.Result)
			}
		})
	}
}
