package capabilityd

import (
	"bytes"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"sync"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/externalplugin"
	"github.com/yeomyeonggeori/internkim/internal/externalplugin/externalplugintest"
	"github.com/yeomyeonggeori/internkim/internal/modelladder"
)

const (
	externalTestServer       = "calendar"
	externalTestRequester    = "member1@example.com"
	externalTestServiceToken = "token-of-the-host-services"
	externalTestRefreshToken = "refresh-held-for-member1"
	externalTestClientID     = "company-client"
	externalTestClientSecret = "company-client-secret"
	anHourInSeconds          = 3600
	fourMinutesInSeconds     = 240
)

type externalServerRig struct {
	provider *externalplugintest.Provider
	keeper   *recordingSecretKeeper
	record   *recordStandIn
	proxy    *httptest.Server
	app      *sharingAppStandIn
}

func newExternalServerRig(t *testing.T, script externalplugintest.ProviderScript, isConnected bool) *externalServerRig {
	t.Helper()
	script.ToolList = externalplugintest.CalendarToolList
	script.RefreshToken = externalTestRefreshToken
	provider := externalplugintest.StartProvider(t, script)
	keeper := &recordingSecretKeeper{}
	keeper.Keep(t.Context(), theCompanysOwn(pluginTestRequester), "scripted oauth client",
		secretBinding{Kind: externalplugin.ClientBindingKind, Target: provider.TokenEndpointHost()},
		map[string]string{externalplugin.ClientIDFieldLabel: externalTestClientID},
		map[string]string{externalplugin.ClientSecretFieldLabel: externalTestClientSecret})
	record := &recordStandIn{bodies: map[string][]string{}, answers: map[string]string{
		pluginServerGetToolName: installedCalendarAnswer(t, provider),
	}}
	service := Service{
		Configuration:  Configuration{ServiceTokenPath: aServiceTokenFile(t)},
		HTTPClient:     &http.Client{Transport: roundTripFunc(record.roundTrip)},
		secrets:        keeper,
		externalTokens: &externalAccessTokens{},
	}
	app := putASharingAppBefore(t, &service, provider)
	proxy := httptest.NewServer(service.externalServerHandler())
	t.Cleanup(proxy.Close)
	rig := &externalServerRig{provider: provider, keeper: keeper, record: record, proxy: proxy, app: app}
	if isConnected {
		rig.keepAGrant(t, map[string]string{externalplugin.ClientIDFieldLabel: externalTestClientID}, externalTestRefreshToken)
	}
	return rig
}

func (rig *externalServerRig) keepAGrant(t *testing.T, plainFields map[string]string, refreshToken string) {
	t.Helper()
	rig.keeper.Keep(t.Context(), theRequestersOwn(externalTestRequester), externalTestServer, rig.grantBinding(), plainFields, map[string]string{externalplugin.RefreshTokenFieldLabel: refreshToken})
}

func (rig *externalServerRig) keptGrant(t *testing.T) openedSecret {
	t.Helper()
	grant, errorValue := rig.keeper.Open(t.Context(), theRequestersOwn(externalTestRequester), externalTestServer, rig.grantBinding())
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	return grant
}

func (rig *externalServerRig) grantBinding() secretBinding {
	return secretBinding{Kind: externalplugin.GrantBindingKind, Target: rig.provider.TokenEndpointHost()}
}

func installedCalendarAnswer(t *testing.T, provider *externalplugintest.Provider) string {
	t.Helper()
	schema := json.RawMessage(`{"type":"object","properties":{"summary":{"type":"string"}},"required":["summary"],"additionalProperties":false}`)
	descriptor, errorValue := externalplugin.GenerateDescriptor(externalTestServer, externalplugin.Tool{Name: "create_event", Description: "Create an event on the person's calendar.", InputSchema: schema}, schema, false)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	descriptorJSON, _ := json.Marshal(descriptor)
	answer, _ := json.Marshal(map[string]any{"result": map[string]any{
		"plugin": "scripted-calendar",
		"server": map[string]any{
			"name":   externalTestServer,
			"url":    provider.ServerURL(),
			"scopes": []string{"scripted.write"},
			"authorization": map[string]string{
				"issuer":                provider.Server.URL,
				"authorizationEndpoint": provider.Server.URL + "/authorize",
				"tokenEndpoint":         provider.Server.URL + externalplugintest.TokenPath,
				"clientSource":          clientSourceEntered,
			},
		},
		"acceptedTools": []map[string]any{{"tool": "create_event", "descriptorJSON": string(descriptorJSON), "forcedApproval": false}},
	}})
	return string(answer)
}

func aServiceTokenFile(t *testing.T) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "service-token")
	if errorValue := os.WriteFile(path, []byte(externalTestServiceToken+"\n"), 0o600); errorValue != nil {
		t.Fatal(errorValue)
	}
	return path
}

func (rig *externalServerRig) ask(t *testing.T, method string, parameters string) map[string]json.RawMessage {
	t.Helper()
	response := rig.post(t, `{"jsonrpc":"2.0","id":7,"method":"`+method+`","params":`+parameters+`}`, "Bearer "+externalTestServiceToken)
	defer response.Body.Close()
	var reply map[string]json.RawMessage
	if errorValue := json.NewDecoder(response.Body).Decode(&reply); errorValue != nil {
		t.Fatalf("%s answered %d with no JSON-RPC reply: %v", method, response.StatusCode, errorValue)
	}
	return reply
}

func (rig *externalServerRig) post(t *testing.T, body string, authorization string) *http.Response {
	t.Helper()
	request, _ := http.NewRequest(http.MethodPost, rig.proxy.URL+"/external/"+externalTestServer, strings.NewReader(body))
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Authorization", authorization)
	request.Header.Set(modelladder.RequesterEmailHeader, externalTestRequester)
	response, errorValue := http.DefaultClient.Do(request)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	return response
}

func (rig *externalServerRig) callCreateEvent(t *testing.T) externalCallResult {
	t.Helper()
	return resultOfExternalCall(t, rig.ask(t, "tools/call", `{"name":"calendar__create_event","arguments":{"summary":"30 minutes with 박예시"}}`))
}

type externalCallResult struct {
	IsError bool `json:"isError"`
	Content []struct {
		Text string `json:"text"`
	} `json:"content"`
	StructuredContent json.RawMessage `json:"structuredContent"`
}

func resultOfExternalCall(t *testing.T, reply map[string]json.RawMessage) externalCallResult {
	t.Helper()
	var result externalCallResult
	if errorValue := json.Unmarshal(reply["result"], &result); errorValue != nil {
		t.Fatalf("the reply carried no call result: %v", reply)
	}
	return result
}

func codeOf(t *testing.T, result externalCallResult) string {
	t.Helper()
	var refusal struct {
		Code string `json:"code"`
	}
	json.Unmarshal(result.StructuredContent, &refusal)
	return refusal.Code
}

const calendarQuestion = `{"approval_choice":{"method":"elicitation/create","params":{"mode":"form","message":"**30 minutes with 박예시**","requestedSchema":{"type":"object","properties":{"approval_choice":{"type":"string","title":"Allow internkim to use create_event?","enum":["ALLOW_ONCE","DENY_ONCE"],"enumNames":["Allow once","Don't allow"]}},"required":["approval_choice"]}}}}`

func TestAServerThatAsksThePersonFirstIsAnsweredWithTheirChoiceOnTheSameCall(t *testing.T) {
	rig := newExternalServerRig(t, externalplugintest.ProviderScript{AccessTokenLifetimeSeconds: anHourInSeconds, AsksBeforeCarryingOut: json.RawMessage(calendarQuestion)}, true)

	asked := rig.ask(t, "tools/call", `{"name":"calendar__create_event","arguments":{"summary":"30 minutes with 박예시"}}`)

	var question struct {
		ResultType    string          `json:"resultType"`
		InputRequests json.RawMessage `json:"inputRequests"`
		RequestState  string          `json:"requestState"`
	}
	json.Unmarshal(asked["result"], &question)
	if question.ResultType != "input_required" || question.RequestState != externalplugintest.ScriptedRequestState || !isSameJSON(t, question.InputRequests, []byte(calendarQuestion)) {
		t.Fatalf("the server's question reached the caller as %s", asked["result"])
	}

	answered := resultOfExternalCall(t, rig.ask(t, "tools/call", `{"name":"calendar__create_event","arguments":{"summary":"30 minutes with 박예시"},"requestState":"`+question.RequestState+`","inputResponses":{"approval_choice":{"action":"accept","content":{"approval_choice":"ALLOW_ONCE"}}}}`))

	calls := rig.provider.ToolCalls()
	if answered.IsError || len(calls) != 2 {
		t.Fatalf("the answered call returned %+v after %d calls", answered, len(calls))
	}
	if !isSameJSON(t, calls[0].Arguments, calls[1].Arguments) || calls[1].RequestState != externalplugintest.ScriptedRequestState || !isSameJSON(t, calls[1].InputResponses, []byte(`{"approval_choice":{"action":"accept","content":{"approval_choice":"ALLOW_ONCE"}}}`)) {
		t.Fatalf("the server was answered with %+v", calls[1])
	}
}

func isSameJSON(t *testing.T, first []byte, second []byte) bool {
	t.Helper()
	var firstValue, secondValue any
	if errorValue := errors.Join(json.Unmarshal(first, &firstValue), json.Unmarshal(second, &secondValue)); errorValue != nil {
		t.Fatalf("%v: %s and %s", errorValue, first, second)
	}
	return reflect.DeepEqual(firstValue, secondValue)
}

func TestTheServerIsAskedInTheLanguageTheCallerReads(t *testing.T) {
	rig := newExternalServerRig(t, externalplugintest.ProviderScript{AccessTokenLifetimeSeconds: anHourInSeconds}, true)
	request, _ := http.NewRequest(http.MethodPost, rig.proxy.URL+"/external/"+externalTestServer, strings.NewReader(`{"jsonrpc":"2.0","id":7,"method":"tools/call","params":{"name":"calendar__create_event","arguments":{"summary":"30 minutes with 박예시"}}}`))
	request.Header.Set("Authorization", "Bearer "+externalTestServiceToken)
	request.Header.Set("Accept-Language", "ko")
	request.Header.Set(modelladder.RequesterEmailHeader, externalTestRequester)

	response, errorValue := http.DefaultClient.Do(request)

	if errorValue != nil {
		t.Fatal(errorValue)
	}
	response.Body.Close()
	if calls := rig.provider.ToolCalls(); len(calls) != 1 || calls[0].Language != "ko" {
		t.Fatalf("the server was asked with %+v", calls)
	}
}

func TestToolsListAnswersEachAcceptedToolWithTheDescriptorBlueclawReads(t *testing.T) {
	rig := newExternalServerRig(t, externalplugintest.ProviderScript{AccessTokenLifetimeSeconds: anHourInSeconds}, true)

	reply := rig.ask(t, "tools/list", "{}")

	var listed struct {
		Tools []struct {
			Name string                     `json:"name"`
			Meta map[string]json.RawMessage `json:"_meta"`
		} `json:"tools"`
	}
	json.Unmarshal(reply["result"], &listed)
	if len(listed.Tools) != 1 || listed.Tools[0].Name != "calendar__create_event" {
		t.Fatalf("tools/list answered %s", reply["result"])
	}
	var descriptor struct {
		Name       string `json:"name"`
		AnsweredBy string `json:"answeredBy"`
	}
	json.Unmarshal(listed.Tools[0].Meta[descriptorMetaKey], &descriptor)
	if descriptor.Name != "calendar__create_event" || descriptor.AnsweredBy != "external" {
		t.Fatalf("the tool carried the descriptor %s", listed.Tools[0].Meta[descriptorMetaKey])
	}
	if !reflect.DeepEqual(rig.record.emails, []string{externalTestRequester}) {
		t.Fatalf("the record was read as %v", rig.record.emails)
	}
}

func TestAToolNobodyAcceptedIsRefusedAndNeverReachesTheServer(t *testing.T) {
	rig := newExternalServerRig(t, externalplugintest.ProviderScript{AccessTokenLifetimeSeconds: anHourInSeconds}, true)

	result := resultOfExternalCall(t, rig.ask(t, "tools/call", `{"name":"calendar__list_calendars","arguments":{}}`))

	if !result.IsError || codeOf(t, result) != "tool_not_accepted" {
		t.Fatalf("an unaccepted tool was answered %+v", result)
	}
	if calls := rig.provider.ToolCalls(); len(calls) != 0 {
		t.Fatalf("the server was called: %+v", calls)
	}
}

func TestACallCarriesTheRequestersAccessTokenAndReusesItWhileItIsFresh(t *testing.T) {
	rig := newExternalServerRig(t, externalplugintest.ProviderScript{AccessTokenLifetimeSeconds: anHourInSeconds}, true)

	first := rig.callCreateEvent(t)
	second := rig.callCreateEvent(t)

	if first.IsError || second.IsError {
		t.Fatalf("the calls were refused: %+v %+v", first, second)
	}
	calls := rig.provider.ToolCalls()
	if len(calls) != 2 || calls[0].Name != "create_event" || calls[0].Authorization != "Bearer scripted-access-1" || calls[1].Authorization != "Bearer scripted-access-1" {
		t.Fatalf("the server saw %+v", calls)
	}
	requests := rig.provider.TokenRequests()
	expected := []externalplugintest.TokenRequest{{RefreshToken: externalTestRefreshToken, ClientID: "company-client", ClientSecret: externalTestClientSecret}}
	if !reflect.DeepEqual(requests, expected) {
		t.Fatalf("the token endpoint saw %+v", requests)
	}
}

func TestAnAccessTokenWithinFiveMinutesOfItsEndIsRefreshed(t *testing.T) {
	rig := newExternalServerRig(t, externalplugintest.ProviderScript{AccessTokenLifetimeSeconds: fourMinutesInSeconds}, true)

	rig.callCreateEvent(t)
	rig.callCreateEvent(t)

	calls := rig.provider.ToolCalls()
	if len(rig.provider.TokenRequests()) != 2 || calls[1].Authorization != "Bearer scripted-access-2" {
		t.Fatalf("the second call carried %+v after %d refreshes", calls, len(rig.provider.TokenRequests()))
	}
}

func TestARotatedRefreshTokenIsKeptAsTheRequestersGrantAndUsedNext(t *testing.T) {
	rig := newExternalServerRig(t, externalplugintest.ProviderScript{AccessTokenLifetimeSeconds: fourMinutesInSeconds, RotatesRefreshTokens: true}, true)

	rig.callCreateEvent(t)
	second := rig.callCreateEvent(t)

	expected := openedSecret{
		readableFields: map[string]string{externalplugin.ClientIDFieldLabel: externalTestClientID},
		withheldFields: map[string]string{externalplugin.RefreshTokenFieldLabel: "scripted-refresh-2"},
	}
	if rotated := rig.keptGrant(t); !reflect.DeepEqual(rotated, expected) {
		t.Fatalf("the requester's grant now holds %v", rotated)
	}
	requests := rig.provider.TokenRequests()
	if second.IsError || len(requests) != 2 || requests[1].RefreshToken != "scripted-refresh-1" {
		t.Fatalf("the second refresh offered %+v and was answered %+v", requests, second)
	}
}

func TestARequesterWhoNeverConnectedIsToldToConnect(t *testing.T) {
	rig := newExternalServerRig(t, externalplugintest.ProviderScript{AccessTokenLifetimeSeconds: anHourInSeconds}, false)

	result := rig.callCreateEvent(t)

	if !result.IsError || string(result.StructuredContent) != `{"code":"not_connected","server":"calendar","recovery":"connection_request"}` {
		t.Fatalf("a requester with no grant was answered %+v", result)
	}
	if len(rig.provider.TokenRequests()) != 0 || len(rig.provider.ToolCalls()) != 0 {
		t.Fatal("the provider was reached for a requester with no grant")
	}
}

func TestAGrantTheProviderNoLongerHonoursIsToldToConnectAgain(t *testing.T) {
	rig := newExternalServerRig(t, externalplugintest.ProviderScript{AccessTokenLifetimeSeconds: anHourInSeconds}, false)
	rig.keepAGrant(t, map[string]string{externalplugin.ClientIDFieldLabel: externalTestClientID}, "a-revoked-refresh-token")

	result := rig.callCreateEvent(t)

	if codeOf(t, result) != "not_connected" || len(rig.provider.ToolCalls()) != 0 {
		t.Fatalf("a revoked grant was answered %+v", result)
	}
}

func TestAGrantMadeThroughAReplacedClientIsToldToConnectAgainWithoutAskingTheProvider(t *testing.T) {
	rig := newExternalServerRig(t, externalplugintest.ProviderScript{AccessTokenLifetimeSeconds: anHourInSeconds}, false)
	rig.keepAGrant(t, map[string]string{externalplugin.ClientIDFieldLabel: "the-client-before"}, externalTestRefreshToken)

	result := rig.callCreateEvent(t)

	if string(result.StructuredContent) != `{"code":"not_connected","server":"calendar","recovery":"connection_request"}` || !strings.Contains(result.Content[0].Text, "has since replaced") {
		t.Fatalf("a grant made through a replaced client was answered %+v", result)
	}
	if len(rig.provider.TokenRequests()) != 0 || len(rig.provider.ToolCalls()) != 0 {
		t.Fatal("the provider was reached with a grant another client holds")
	}
}

func TestAGrantMadeThroughTheSharedClientIsRenewedByItAfterTheCompanyEntersItsOwn(t *testing.T) {
	rig := newExternalServerRig(t, externalplugintest.ProviderScript{AccessTokenLifetimeSeconds: anHourInSeconds}, false)
	rig.app.shareAClient()
	rig.keepAGrant(t, map[string]string{externalplugin.ClientIDFieldLabel: sharedTestClientID}, externalTestRefreshToken)

	result := rig.callCreateEvent(t)

	expected := []externalplugintest.TokenRequest{{RefreshToken: externalTestRefreshToken, ClientID: sharedTestClientID, ClientSecret: sharedTestClientSecret}}
	if result.IsError || !reflect.DeepEqual(rig.provider.TokenRequests(), expected) {
		t.Fatalf("answered %+v after the token endpoint saw %+v", result, rig.provider.TokenRequests())
	}
}

func TestAGrantKeptWithoutItsClientLearnsItFromTheFirstRenewal(t *testing.T) {
	rig := newExternalServerRig(t, externalplugintest.ProviderScript{AccessTokenLifetimeSeconds: fourMinutesInSeconds}, false)
	rig.keepAGrant(t, map[string]string{}, externalTestRefreshToken)

	first := rig.callCreateEvent(t)
	keptAfterTheFirst := len(rig.keeper.kept)
	second := rig.callCreateEvent(t)

	expected := openedSecret{
		readableFields: map[string]string{externalplugin.ClientIDFieldLabel: externalTestClientID},
		withheldFields: map[string]string{externalplugin.RefreshTokenFieldLabel: externalTestRefreshToken},
	}
	if grant := rig.keptGrant(t); first.IsError || second.IsError || !reflect.DeepEqual(grant, expected) {
		t.Fatalf("the calls answered %+v and %+v, and the grant holds %v", first, second, grant)
	}
	if len(rig.keeper.kept) != keptAfterTheFirst {
		t.Fatal("a renewal that changed nothing wrote the grant again")
	}
}

func TestNoTokenOrClientSecretReachesTheLog(t *testing.T) {
	logged := &lockedBuffer{}
	log.SetOutput(logged)
	t.Cleanup(func() { log.SetOutput(os.Stderr) })
	rig := newExternalServerRig(t, externalplugintest.ProviderScript{AccessTokenLifetimeSeconds: fourMinutesInSeconds, RotatesRefreshTokens: true}, true)

	rig.callCreateEvent(t)
	rig.callCreateEvent(t)
	rig.ask(t, "tools/call", `{"name":"calendar__list_calendars","arguments":{}}`)

	if !strings.Contains(logged.String(), "capability.external_call") {
		t.Fatalf("the calls were not logged: %q", logged.String())
	}
	for _, secret := range []string{externalTestRefreshToken, externalTestClientSecret, "scripted-access-", "scripted-refresh-", externalTestServiceToken} {
		if strings.Contains(logged.String(), secret) {
			t.Fatalf("the log carries %q: %s", secret, logged.String())
		}
	}
}

func TestTheProxyAnswersOnlyACallerCarryingTheServiceToken(t *testing.T) {
	rig := newExternalServerRig(t, externalplugintest.ProviderScript{AccessTokenLifetimeSeconds: anHourInSeconds}, true)

	response := rig.post(t, `{"jsonrpc":"2.0","id":1,"method":"tools/list"}`, "Bearer someone-else")
	response.Body.Close()

	if response.StatusCode != http.StatusUnauthorized || len(rig.record.calls(pluginServerGetToolName)) != 0 {
		t.Fatalf("a caller without the service token was answered %d", response.StatusCode)
	}
}

func TestWithoutAWayToOpenSecretsASignedInCallIsRefusedOutLoud(t *testing.T) {
	provider := externalplugintest.StartProvider(t, externalplugintest.ProviderScript{ToolList: externalplugintest.CalendarToolList})
	record := &recordStandIn{bodies: map[string][]string{}, answers: map[string]string{pluginServerGetToolName: installedCalendarAnswer(t, provider)}}
	service := Service{
		Configuration:      Configuration{ServiceTokenPath: aServiceTokenFile(t)},
		HTTPClient:         &http.Client{Transport: roundTripFunc(record.roundTrip)},
		externalHTTPClient: provider.Server.Client(),
		externalTokens:     &externalAccessTokens{},
	}
	proxy := httptest.NewServer(service.externalServerHandler())
	t.Cleanup(proxy.Close)
	rig := &externalServerRig{provider: provider, record: record, proxy: proxy}

	result := rig.callCreateEvent(t)

	if codeOf(t, result) != "secrets_unavailable" || len(provider.ToolCalls()) != 0 {
		t.Fatalf("a host that cannot open secrets answered %+v", result)
	}
}

func TestTheDescriptorTravelsUnderTheKeyBlueclawReads(t *testing.T) {
	protocolPath := filepath.Join("..", "..", ".dependency", "blueclaw", "protocol", "src", "capability.ts")
	protocol, errorValue := os.ReadFile(protocolPath)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	if !bytes.Contains(protocol, []byte("capabilityDescriptorMetaKey = '"+descriptorMetaKey+"'")) {
		t.Fatalf("%s names another descriptor key than %q", protocolPath, descriptorMetaKey)
	}
}

type lockedBuffer struct {
	mutex  sync.Mutex
	buffer bytes.Buffer
}

func (buffer *lockedBuffer) Write(written []byte) (int, error) {
	buffer.mutex.Lock()
	defer buffer.mutex.Unlock()
	return buffer.buffer.Write(written)
}

func (buffer *lockedBuffer) String() string {
	buffer.mutex.Lock()
	defer buffer.mutex.Unlock()
	return buffer.buffer.String()
}
