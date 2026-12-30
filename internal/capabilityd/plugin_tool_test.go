package capabilityd

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"strings"
	"sync"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/blueclawworkspace"
	"github.com/yeomyeonggeori/internkim/internal/capabilities"
	"github.com/yeomyeonggeori/internkim/internal/externalplugin"
	"github.com/yeomyeonggeori/internkim/internal/externalplugin/externalplugintest"
	"github.com/yeomyeonggeori/internkim/pkg/capabilityprotocol"
)

const (
	pluginTestAppURL     = "https://intern.example.com"
	pluginTestRepository = "https://git.example.com/plugins"
	pluginTestRequester  = "member1@example.com"
)

var pluginTestCommit = strings.Repeat("c", 40)

type copiedPluginFetcher struct {
	files      map[string]string
	directory  map[string]string
	references map[string]string
	sources    []externalplugin.Source
	resolved   []string
	listed     []string
}

func (fetcher *copiedPluginFetcher) ResolveCommit(_ context.Context, _ string, reference string) (string, error) {
	fetcher.resolved = append(fetcher.resolved, reference)
	commit, isKnown := fetcher.references[reference]
	if !isKnown {
		return "", fmt.Errorf("couldn't find remote ref %s", reference)
	}
	return commit, nil
}

func (fetcher *copiedPluginFetcher) Fetch(_ context.Context, source externalplugin.Source) (externalplugin.Checkout, error) {
	fetcher.sources = append(fetcher.sources, source)
	directory, errorValue := os.MkdirTemp("", "plugin-test-")
	if errorValue != nil {
		return externalplugin.Checkout{}, errorValue
	}
	for name, content := range fetcher.files {
		target := filepath.Join(directory, filepath.FromSlash(name))
		os.MkdirAll(filepath.Dir(target), 0o755)
		os.WriteFile(target, []byte(content), 0o644)
	}
	return externalplugin.Checkout{Directory: directory}, nil
}

func (fetcher *copiedPluginFetcher) ListDirectory(_ context.Context, repository string, commit string) (externalplugin.Directory, error) {
	fetcher.listed = append(fetcher.listed, repository+"@"+commit)
	pluginsPath, errorValue := os.MkdirTemp("", "plugin-directory-test-")
	if errorValue != nil {
		return externalplugin.Directory{}, errorValue
	}
	defer os.RemoveAll(pluginsPath)
	for name, content := range fetcher.directory {
		target := filepath.Join(pluginsPath, filepath.FromSlash(name))
		os.MkdirAll(filepath.Dir(target), 0o755)
		os.WriteFile(target, []byte(content), 0o644)
	}
	return externalplugin.ReadDirectory(pluginsPath)
}

type keptSecret struct {
	owner        secretOwner
	name         string
	binding      secretBinding
	plainFields  map[string]string
	secretFields map[string]string
}

type recordingSecretKeeper struct {
	mutex sync.Mutex
	kept  []keptSecret
}

func (keeper *recordingSecretKeeper) Keep(_ context.Context, owner secretOwner, name string, binding secretBinding, plainFields map[string]string, secretFields map[string]string) error {
	keeper.mutex.Lock()
	defer keeper.mutex.Unlock()
	keeper.kept = append(keeper.kept, keptSecret{owner: owner, name: name, binding: binding, plainFields: plainFields, secretFields: secretFields})
	return nil
}

func (keeper *recordingSecretKeeper) Open(_ context.Context, owner secretOwner, name string, binding secretBinding) (openedSecret, error) {
	return keeper.latest(func(secret keptSecret) bool {
		return isOwnedBy(secret.owner, owner) && secret.name == name && secret.binding == binding
	})
}

func (keeper *recordingSecretKeeper) OpenBoundTo(_ context.Context, owner secretOwner, binding secretBinding) (openedSecret, error) {
	return keeper.latest(func(secret keptSecret) bool {
		return isOwnedBy(secret.owner, owner) && secret.binding == binding
	})
}

func (keeper *recordingSecretKeeper) RefusalToKeep(context.Context, secretOwner, string) (string, error) {
	return "", nil
}

func (keeper *recordingSecretKeeper) latest(isWanted func(keptSecret) bool) (openedSecret, error) {
	keeper.mutex.Lock()
	defer keeper.mutex.Unlock()
	for _, secret := range slices.Backward(keeper.kept) {
		if isWanted(secret) {
			return openedSecret{readableFields: secret.plainFields, withheldFields: secret.secretFields}, nil
		}
	}
	return openedSecret{}, errSecretNotKept
}

func isOwnedBy(kept secretOwner, asked secretOwner) bool {
	if asked.isTheCompany {
		return kept.isTheCompany
	}
	return !kept.isTheCompany && kept.requesterEmail == asked.requesterEmail
}

type recordStandIn struct {
	mutex   sync.Mutex
	answers map[string]string
	bodies  map[string][]string
	emails  []string
}

func (record *recordStandIn) roundTrip(request *http.Request) (*http.Response, error) {
	body, _ := io.ReadAll(request.Body)
	toolName := strings.TrimSuffix(strings.TrimPrefix(request.URL.Path, "/record/api/tools/"), "/invoke")
	record.mutex.Lock()
	defer record.mutex.Unlock()
	record.bodies[toolName] = append(record.bodies[toolName], string(body))
	record.emails = append(record.emails, request.Header.Get(admindRequesterEmailHeader))
	answer, isKnown := record.answers[toolName]
	if !isKnown {
		return &http.Response{StatusCode: http.StatusNotFound, Body: io.NopCloser(strings.NewReader(`{"error":"no such tool"}`))}, nil
	}
	return &http.Response{StatusCode: http.StatusOK, Body: io.NopCloser(strings.NewReader(answer)), Header: http.Header{"Content-Type": {"application/json"}}}, nil
}

func (record *recordStandIn) calls(toolName string) []string {
	record.mutex.Lock()
	defer record.mutex.Unlock()
	return record.bodies[toolName]
}

type pluginTestRig struct {
	service  Service
	provider *externalplugintest.Provider
	fetcher  *copiedPluginFetcher
	keeper   *recordingSecretKeeper
	record   *recordStandIn
	app      *sharingAppStandIn
}

func newPluginTestRig(t *testing.T, script externalplugintest.ProviderScript, keptSecrets string) *pluginTestRig {
	t.Helper()
	script.ToolList = externalplugintest.CalendarToolList
	provider := externalplugintest.StartProvider(t, script)
	fetcher := &copiedPluginFetcher{files: map[string]string{
		"plugin.json":           `{"$schema":"` + blueclawworkspace.PluginSchemaWithServerExtensionsURL + `","name":"scripted-calendar","version":"0.1.0"}`,
		"mcp.json":              `{"$schema":"https://agent-plugins.org/schemas/1.1.0/mcp.schema.json","mcpServers":{"calendar":{"type":"streamable-http","url":"` + provider.ServerURL() + `","extensions":{"kim.intern":{"oauth":{"scopes":["scripted.write"],"authorizationParameters":{"access_type":"offline"}}}}}}}`,
		"skills/setup/SKILL.md": "---\nname: setup\n---\n",
	}}
	record := &recordStandIn{bodies: map[string][]string{}, answers: map[string]string{
		secretListToolName: `{"result":{"count":0,"secrets":` + keptSecrets + `}}`,
		pluginSetToolName:  `{"result":{"pluginID":"plugin-1","name":"scripted-calendar","version":"0.1.0","repository":"` + pluginTestRepository + `","commit":"` + pluginTestCommit + `","path":"","servers":[],"acceptedTools":[],"skills":["setup"],"installedBy":"member-1","installedAt":"2026-12-17T00:00:00Z"}}`,
		pluginListToolName: `{"result":{"count":1,"plugins":[{"pluginID":"plugin-1","name":"scripted-calendar","repository":"` + pluginTestRepository + `","commit":"` + strings.Repeat("b", 40) + `","path":"kit"}]}}`,
	}}
	keeper := &recordingSecretKeeper{}
	service := Service{
		HTTPClient:    &http.Client{Transport: answeringDirectCallRedemption(roundTripFunc(record.roundTrip))},
		pluginFetcher: fetcher,
		secrets:       keeper,
	}
	app := putASharingAppBefore(t, &service, provider)
	return &pluginTestRig{service: service, provider: provider, fetcher: fetcher, keeper: keeper, record: record, app: app}
}

func pluginCall(toolName string, input string) string {
	call, _ := json.Marshal(map[string]any{
		"toolName": toolName,
		"input":    json.RawMessage(input),
		"context":  map[string]string{"requesterEmail": pluginTestRequester, "directCallID": directCallMadeByTheRequester},
	})
	return string(call)
}

func pluginAddCall(acceptedTools string) string {
	return pluginCall(pluginAddToolName, `{"repository":"`+pluginTestRepository+`","commit":"`+pluginTestCommit+`","acceptedTools":`+acceptedTools+`}`)
}

func (rig *pluginTestRig) resolve(t *testing.T, call string) capabilities.ToolInvokeResponse {
	t.Helper()
	var named struct {
		ToolName string `json:"toolName"`
	}
	json.Unmarshal([]byte(call), &named)
	response, errorValue := rig.service.resolveCapabilityToolTarget(context.Background(), named.ToolName, strings.NewReader(call))
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	return response
}

func (rig *pluginTestRig) invoke(t *testing.T, call string) capabilities.ToolInvokeResponse {
	t.Helper()
	var named struct {
		ToolName string `json:"toolName"`
	}
	json.Unmarshal([]byte(call), &named)
	response, errorValue := rig.service.invokeCapabilityTool(context.Background(), named.ToolName, strings.NewReader(call))
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	return response
}

func TestThePluginReviewIsFoldedWholeBeneathTheApprovalQuestion(t *testing.T) {
	rig := newPluginTestRig(t, externalplugintest.ProviderScript{IsProtected: true}, "[]")
	target := rig.reviewedTarget(t, pluginAddCall(`["calendar__create_event","calendar__list_events"]`))
	for _, fact := range []string{
		"commit: " + pluginTestCommit,
		"server calendar at " + rig.provider.ServerURL(),
		"scopes: scripted.write",
		"authorization parameters: access_type=offline",
		"accepted: calendar__list_events (read, never asks), calendar__create_event (external_send, asks first)",
		"not accepted: calendar__list_calendars (read)",
		"schema of calendar__create_event adapted: ",
		"inlined #/$defs/Attendee at #/properties/attendees/items",
		signInWithAClientAnAdministratorEnters + ": " + rig.provider.TokenEndpointHost(),
		"skills: setup",
	} {
		if !strings.Contains(target.Detail, fact) {
			t.Fatalf("the review does not say %q:\n%s", fact, target.Detail)
		}
	}
	if target.Preview != "" || target.Title != "scripted-calendar 0.1.0" {
		t.Fatalf("the review is no quotation and the plugin is named by name and version, got %+v", target)
	}
	if calls := rig.record.calls(pluginSetToolName); len(calls) != 0 {
		t.Fatalf("asking wrote the plugin: %v", calls)
	}
}

func TestTheApprovalQuestionIsWordedFromThePluginsFactsWithoutItsSchemaAdaptations(t *testing.T) {
	rig := newPluginTestRig(t, externalplugintest.ProviderScript{IsProtected: true}, "[]")
	target := rig.reviewedTarget(t, pluginAddCall(`["calendar__create_event","calendar__list_events"]`))
	var facts pluginReviewFacts
	if errorValue := json.Unmarshal(target.Facts, &facts); errorValue != nil {
		t.Fatalf("facts %s: %v", target.Facts, errorValue)
	}
	expectedServer := serverReviewFacts{
		Server:                    "calendar",
		SignIn:                    signInWithAClientAnAdministratorEnters,
		SignInHost:                rig.provider.TokenEndpointHost(),
		Scopes:                    []string{"scripted.write"},
		ToolsThatRunWithoutAsking: []string{"list_events"},
		ToolsThatAskEveryTime:     []string{"create_event"},
		ToolsNotAccepted:          []string{"list_calendars"},
	}
	if facts.Plugin != "scripted-calendar" || facts.Version != "0.1.0" || facts.Repository != pluginTestRepository || !reflect.DeepEqual(facts.Skills, []string{"setup"}) || len(facts.Servers) != 1 || !reflect.DeepEqual(facts.Servers[0], expectedServer) {
		t.Fatalf("facts = %+v", facts)
	}
	if strings.Contains(string(target.Facts), "$defs") || strings.Contains(string(target.Facts), pluginTestCommit) {
		t.Fatalf("schema adaptations and the commit belong to the folded review, never the question, got %s", target.Facts)
	}
}

func (rig *pluginTestRig) reviewedTarget(t *testing.T, call string) capabilities.ApprovalTarget {
	t.Helper()
	response := rig.resolve(t, call)
	var target capabilities.ApprovalTarget
	if errorValue := json.Unmarshal(response.Result, &target); errorValue != nil || response.Status != "resolved" {
		t.Fatalf("response = %+v", response)
	}
	return target
}

func TestAskingAboutAPluginWritesNothing(t *testing.T) {
	rig := newPluginTestRig(t, externalplugintest.ProviderScript{IsProtected: true}, "[]")
	rig.reviewedTarget(t, pluginAddCall(`["calendar__create_event","calendar__list_events"]`))
	if calls := rig.record.calls(pluginSetToolName); len(calls) != 0 {
		t.Fatalf("asking wrote the plugin: %v", calls)
	}
}

func TestInstallingKeepsEachAcceptedToolsDescriptorThroughTheRecordAsTheRequester(t *testing.T) {
	rig := newPluginTestRig(t, externalplugintest.ProviderScript{IsProtected: true}, "[]")
	response := rig.invoke(t, pluginAddCall(`["calendar__create_event"]`))
	if response.IsError {
		t.Fatalf("response = %+v", response)
	}
	var kept pluginSetInput
	if errorValue := json.Unmarshal([]byte(rig.record.calls(pluginSetToolName)[0]), &struct {
		Input *pluginSetInput `json:"input"`
	}{Input: &kept}); errorValue != nil {
		t.Fatal(errorValue)
	}
	if len(kept.AcceptedTools) != 1 || kept.AcceptedTools[0].Tool != "create_event" || !strings.Contains(kept.AcceptedTools[0].OriginalInputSchemaJSON, "$ref") {
		t.Fatalf("kept tools = %+v", kept.AcceptedTools)
	}
	var descriptor capabilityprotocol.Descriptor
	json.Unmarshal([]byte(kept.AcceptedTools[0].DescriptorJSON), &descriptor)
	if errorValue := capabilityprotocol.ValidateDescriptor(descriptor); errorValue != nil || descriptor.Name != "calendar__create_event" || !descriptor.RequiresApproval {
		t.Fatalf("descriptor %s asking %v: %v", descriptor.Name, descriptor.RequiresApproval, errorValue)
	}
	if kept.Servers[0].Authorization == nil || kept.Servers[0].Authorization.ClientSource != clientSourceEntered || !reflect.DeepEqual(kept.Servers[0].AuthorizationParameters, []authorizationParameter{{Name: "access_type", Value: "offline"}}) {
		t.Fatalf("servers = %+v", kept.Servers)
	}
	for _, email := range rig.record.emails {
		if email != pluginTestRequester {
			t.Fatalf("the record was asked as %q", email)
		}
	}
	var answer struct {
		PluginID         string            `json:"pluginID"`
		ToolsNotAccepted []toolNotAccepted `json:"toolsNotAccepted"`
		ClientMissing    []missingClient   `json:"clientMissing"`
	}
	json.Unmarshal(response.Result, &answer)
	expectedMissing := []missingClient{{Server: "calendar", TokenEndpointHost: rig.provider.TokenEndpointHost(), RedirectURI: pluginTestAppURL + "/oauth/callback"}}
	if answer.PluginID != "plugin-1" || !reflect.DeepEqual(answer.ClientMissing, expectedMissing) || len(answer.ToolsNotAccepted) != 2 {
		t.Fatalf("answer = %+v", answer)
	}
}

func TestAServerThatReadsTheClientDocumentNeedsNoClientKept(t *testing.T) {
	rig := newPluginTestRig(t, externalplugintest.ProviderScript{IsProtected: true, IsClientMetadataDocumentSupported: true, HasRegistration: true}, "[]")
	response := rig.invoke(t, pluginAddCall("[]"))
	var answer struct {
		ClientMissing []missingClient `json:"clientMissing"`
	}
	json.Unmarshal(response.Result, &answer)
	if response.IsError || len(answer.ClientMissing) != 0 || len(rig.provider.Registrations()) != 0 || len(rig.record.calls(secretListToolName)) != 0 {
		t.Fatalf("response = %+v, registrations = %v", response, rig.provider.Registrations())
	}
	if !strings.Contains(rig.record.calls(pluginSetToolName)[0], `"clientSource":"metadata_document"`) {
		t.Fatalf("kept %s", rig.record.calls(pluginSetToolName)[0])
	}
}

func TestAServerThatRegistersClientsGetsOneKeptForTheCompanyOnceApproved(t *testing.T) {
	rig := newPluginTestRig(t, externalplugintest.ProviderScript{IsProtected: true, HasRegistration: true}, "[]")
	rig.resolve(t, pluginAddCall("[]"))
	if registrations := rig.provider.Registrations(); len(registrations) != 0 {
		t.Fatalf("asking registered a client: %v", registrations)
	}
	rig.invoke(t, pluginAddCall("[]"))
	expected := []keptSecret{{
		owner:        theCompanysOwn(pluginTestRequester),
		name:         rig.provider.TokenEndpointHost() + " oauth client",
		binding:      secretBinding{Kind: externalplugin.ClientBindingKind, Target: rig.provider.TokenEndpointHost()},
		plainFields:  map[string]string{externalplugin.ClientIDFieldLabel: externalplugintest.ScriptedClientID},
		secretFields: map[string]string{externalplugin.ClientSecretFieldLabel: "registered-secret"},
	}}
	if !reflect.DeepEqual(rig.keeper.kept, expected) {
		t.Fatalf("kept %+v, want %+v", rig.keeper.kept, expected)
	}
	if !strings.Contains(rig.record.calls(pluginSetToolName)[0], `"clientSource":"registered"`) {
		t.Fatalf("kept %s", rig.record.calls(pluginSetToolName)[0])
	}
}

func TestAClientTheCompanyKeepsIsNeitherRegisteredAgainNorAskedFor(t *testing.T) {
	rig := newPluginTestRig(t, externalplugintest.ProviderScript{IsProtected: true, HasRegistration: true}, "")
	kept := `[{"owner":"company","bindingKind":"host","bindingTarget":"` + rig.provider.TokenEndpointHost() + `","plainFields":[{"label":"클라이언트 ID","value":"entered"}]}]`
	rig.record.answers[secretListToolName] = `{"result":{"count":1,"secrets":` + kept + `}}`
	response := rig.invoke(t, pluginAddCall("[]"))
	var answer struct {
		ClientMissing []missingClient `json:"clientMissing"`
	}
	json.Unmarshal(response.Result, &answer)
	if response.IsError || len(answer.ClientMissing) != 0 || len(rig.provider.Registrations()) != 0 || len(rig.keeper.kept) != 0 {
		t.Fatalf("response = %+v, kept = %+v", response, rig.keeper.kept)
	}
}

func TestAServerWhoseClientIsSharedAsksNoAdministratorForOne(t *testing.T) {
	rig := newPluginTestRig(t, externalplugintest.ProviderScript{IsProtected: true}, "[]")
	rig.app.shareAClient()

	review := rig.resolve(t, pluginAddCall("[]"))
	response := rig.invoke(t, pluginAddCall("[]"))

	if !strings.Contains(string(review.Result), signInWithTheSharedClient) {
		t.Fatalf("the administrator was shown %s", review.Result)
	}
	var answer struct {
		ClientMissing []missingClient `json:"clientMissing"`
	}
	json.Unmarshal(response.Result, &answer)
	if response.IsError || len(answer.ClientMissing) != 0 {
		t.Fatalf("response = %+v", response)
	}
}

func TestAToolNoServerListsRefusesTheInstallNamingTheOnesTheyDo(t *testing.T) {
	rig := newPluginTestRig(t, externalplugintest.ProviderScript{IsProtected: true}, "[]")
	response := rig.invoke(t, pluginAddCall(`["calendar__delete_everything"]`))
	if !response.IsError || response.ErrorCode != "tool_not_acceptable" || !strings.Contains(response.Message, "calendar__create_event") {
		t.Fatalf("response = %+v", response)
	}
	if len(rig.record.calls(pluginSetToolName)) != 0 {
		t.Fatal("a refused install wrote the plugin")
	}
}

func TestAStdioServerRefusesTheInstallNamingIt(t *testing.T) {
	rig := newPluginTestRig(t, externalplugintest.ProviderScript{}, "[]")
	rig.fetcher.files["mcp.json"] = `{"$schema":"https://agent-plugins.org/schemas/1.1.0/mcp.schema.json","mcpServers":{"local-tools":{"type":"stdio","command":"./run"}}}`
	response := rig.resolve(t, pluginAddCall("[]"))
	if !response.IsError || response.ErrorCode != "plugin_unreadable" || !strings.Contains(response.Message, "server local-tools") {
		t.Fatalf("response = %+v", response)
	}
}

func TestUpdatingAPluginReadsItAgainWhereItWasInstalledFrom(t *testing.T) {
	rig := newPluginTestRig(t, externalplugintest.ProviderScript{IsProtected: true}, "[]")
	response := rig.invoke(t, pluginCall(pluginUpdateToolName, `{"pluginHint":"scripted-calendar","commit":"`+pluginTestCommit+`","acceptedTools":["calendar__list_events"]}`))
	if response.IsError {
		t.Fatalf("response = %+v", response)
	}
	expected := externalplugin.Source{Repository: pluginTestRepository, Commit: pluginTestCommit, Path: "kit"}
	if !reflect.DeepEqual(rig.fetcher.sources, []externalplugin.Source{expected}) {
		t.Fatalf("fetched %+v", rig.fetcher.sources)
	}
}

func TestUpdatingToACommitWhereThePluginHasAnotherNameIsRefused(t *testing.T) {
	rig := newPluginTestRig(t, externalplugintest.ProviderScript{IsProtected: true}, "[]")
	rig.fetcher.files["plugin.json"] = `{"$schema":"` + blueclawworkspace.PluginSchemaWithServerExtensionsURL + `","name":"renamed","version":"0.2.0"}`
	response := rig.resolve(t, pluginCall(pluginUpdateToolName, `{"pluginHint":"plugin-1","acceptedTools":[]}`))
	if !response.IsError || response.ErrorCode != "plugin_renamed" {
		t.Fatalf("response = %+v", response)
	}
}

func TestUpdatingAPluginNobodyInstalledOffersTheNearest(t *testing.T) {
	rig := newPluginTestRig(t, externalplugintest.ProviderScript{IsProtected: true}, "[]")
	response := rig.resolve(t, pluginCall(pluginUpdateToolName, `{"pluginHint":"scripted-calender","acceptedTools":[]}`))
	if !response.IsError || response.ErrorCode != "interaction_required" || !strings.Contains(response.Message, "scripted-calendar (plugin-1)") {
		t.Fatalf("response = %+v", response)
	}
}

func narrowedToTheReviewedCommit(t *testing.T, call string, target capabilities.ApprovalTarget) string {
	t.Helper()
	var document map[string]json.RawMessage
	json.Unmarshal([]byte(call), &document)
	var input map[string]any
	json.Unmarshal(document["input"], &input)
	input[target.InputField] = target.ID
	document["input"], _ = json.Marshal(input)
	narrowed, _ := json.Marshal(document)
	return string(narrowed)
}

func TestAPluginNamedByABranchInstallsTheCommitTheAdministratorReviewed(t *testing.T) {
	rig := newPluginTestRig(t, externalplugintest.ProviderScript{IsProtected: true}, "[]")
	reviewedCommit, laterCommit := strings.Repeat("d", 40), strings.Repeat("e", 40)
	rig.fetcher.references = map[string]string{"main": reviewedCommit}
	call := pluginCall(pluginAddToolName, `{"repository":"`+pluginTestRepository+`","reference":"main","acceptedTools":[]}`)
	var target capabilities.ApprovalTarget
	json.Unmarshal(rig.resolve(t, call).Result, &target)
	if target.InputField != pluginCommitField || target.ID != reviewedCommit || !strings.Contains(target.Detail, "commit: "+reviewedCommit+", where main points now") {
		t.Fatalf("target = %+v", target)
	}
	rig.fetcher.references["main"] = laterCommit
	if response := rig.invoke(t, narrowedToTheReviewedCommit(t, call, target)); response.IsError {
		t.Fatalf("response = %+v", response)
	}
	if !strings.Contains(rig.record.calls(pluginSetToolName)[0], `"commit":"`+reviewedCommit+`"`) || len(rig.fetcher.resolved) != 1 {
		t.Fatalf("kept %s after resolving %v", rig.record.calls(pluginSetToolName)[0], rig.fetcher.resolved)
	}
}

func TestAPluginNamedByNeitherCommitNorBranchIsReadAtTheDefaultBranch(t *testing.T) {
	rig := newPluginTestRig(t, externalplugintest.ProviderScript{IsProtected: true}, "[]")
	rig.fetcher.references = map[string]string{externalplugin.DefaultBranchReference: pluginTestCommit}
	response := rig.resolve(t, pluginCall(pluginAddToolName, `{"repository":"`+pluginTestRepository+`","acceptedTools":[]}`))
	if response.IsError || len(rig.fetcher.sources) != 1 || rig.fetcher.sources[0].Commit != pluginTestCommit {
		t.Fatalf("response = %+v, fetched %+v", response, rig.fetcher.sources)
	}
}

func TestABranchTheRepositoryLacksRefusesTheInstallNamingIt(t *testing.T) {
	rig := newPluginTestRig(t, externalplugintest.ProviderScript{IsProtected: true}, "[]")
	response := rig.resolve(t, pluginCall(pluginAddToolName, `{"repository":"`+pluginTestRepository+`","reference":"release","acceptedTools":[]}`))
	if !response.IsError || response.ErrorCode != "reference_unresolved" || !strings.Contains(response.Message, "release") || len(rig.fetcher.sources) != 0 {
		t.Fatalf("response = %+v", response)
	}
}

func skillNaming(toolNames string) string {
	return "---\nname: setup\nmetadata:\n  " + externalplugin.SkillToolReferencesKey + ": \"" + toolNames + "\"\n---\n"
}

func (rig *pluginTestRig) keptToolNames(t *testing.T) []string {
	t.Helper()
	calls := rig.record.calls(pluginSetToolName)
	if len(calls) != 1 {
		t.Fatalf("plugin_set was called %d times", len(calls))
	}
	var kept pluginSetInput
	json.Unmarshal([]byte(calls[0]), &struct {
		Input *pluginSetInput `json:"input"`
	}{Input: &kept})
	names := []string{}
	for _, tool := range kept.AcceptedTools {
		names = append(names, externalplugin.ToolName(tool.Server, tool.Tool)+map[bool]string{true: " asks first"}[tool.ForcedApproval])
	}
	slices.Sort(names)
	return names
}

func pluginAddCallNamingNoTool() string {
	return pluginCall(pluginAddToolName, `{"repository":"`+pluginTestRepository+`","commit":"`+pluginTestCommit+`"}`)
}

func TestAPluginInstalledWithoutNamingToolsAcceptsTheOnesItsSkillsName(t *testing.T) {
	rig := newPluginTestRig(t, externalplugintest.ProviderScript{IsProtected: true}, "[]")
	rig.fetcher.files["skills/meeting/SKILL.md"] = skillNaming("calendar__create_event calendar__list_events secret_list")
	var target capabilities.ApprovalTarget
	json.Unmarshal(rig.resolve(t, pluginAddCallNamingNoTool()).Result, &target)
	if !strings.Contains(target.Detail, "not accepted: calendar__list_calendars (read)") {
		t.Fatalf("the review does not leave out the tool no skill names:\n%s", target.Detail)
	}
	if response := rig.invoke(t, pluginAddCallNamingNoTool()); response.IsError {
		t.Fatalf("response = %+v", response)
	}
	if kept := rig.keptToolNames(t); !reflect.DeepEqual(kept, []string{"calendar__create_event", "calendar__list_events"}) {
		t.Fatalf("kept %v", kept)
	}
}

func TestAPluginWhoseSkillsNameNoToolAcceptsEveryToolItsServersList(t *testing.T) {
	rig := newPluginTestRig(t, externalplugintest.ProviderScript{IsProtected: true}, "[]")
	if response := rig.invoke(t, pluginAddCallNamingNoTool()); response.IsError {
		t.Fatalf("response = %+v", response)
	}
	if kept := rig.keptToolNames(t); !reflect.DeepEqual(kept, []string{"calendar__create_event", "calendar__list_calendars", "calendar__list_events"}) {
		t.Fatalf("kept %v", kept)
	}
}

func TestAToolASkillNamesThatNoServerListsIsLeftOutAndNamedInTheReview(t *testing.T) {
	rig := newPluginTestRig(t, externalplugintest.ProviderScript{IsProtected: true}, "[]")
	rig.fetcher.files["skills/setup/SKILL.md"] = skillNaming("calendar__list_events calendar__delete_everything")
	response := rig.resolve(t, pluginAddCallNamingNoTool())
	var target capabilities.ApprovalTarget
	json.Unmarshal(response.Result, &target)
	if response.IsError || !strings.Contains(target.Detail, "named but listed by no server, so left out: calendar__delete_everything") {
		t.Fatalf("response = %+v\n%s", response, target.Detail)
	}
	rig.invoke(t, pluginAddCallNamingNoTool())
	if kept := rig.keptToolNames(t); !reflect.DeepEqual(kept, []string{"calendar__list_events"}) {
		t.Fatalf("kept %v", kept)
	}
}

func TestInstallingAnswersTheSetupSkillByTheNameSkillSearchFetches(t *testing.T) {
	rig := newPluginTestRig(t, externalplugintest.ProviderScript{IsProtected: true}, "[]")
	rig.fetcher.files["plugin.json"] = `{"$schema":"` + blueclawworkspace.PluginSchemaWithServerExtensionsURL + `","name":"scripted-calendar","version":"0.1.0","extensions":{"` + externalplugin.ExtensionNamespace + `":{"setupSkill":"setup"}}}`
	response := rig.invoke(t, pluginAddCall("[]"))
	var answer struct {
		SetupSkill *string `json:"setupSkill"`
	}
	json.Unmarshal(response.Result, &answer)
	if response.IsError || answer.SetupSkill == nil || *answer.SetupSkill != "scripted-calendar:setup" {
		t.Fatalf("response = %+v", response)
	}
}

func TestUpdatingWithoutNamingToolsKeepsTheAcceptedOnesAndAddsWhatTheSkillsNowName(t *testing.T) {
	rig := newPluginTestRig(t, externalplugintest.ProviderScript{IsProtected: true}, "[]")
	rig.record.answers[pluginListToolName] = `{"result":{"count":1,"plugins":[{"pluginID":"plugin-1","name":"scripted-calendar","repository":"` + pluginTestRepository + `","commit":"` + strings.Repeat("b", 40) + `","path":"","acceptedTools":[{"server":"calendar","tool":"list_calendars","forcedApproval":true}]}]}}`
	rig.fetcher.files["skills/setup/SKILL.md"] = skillNaming("calendar__create_event")
	if response := rig.invoke(t, pluginCall(pluginUpdateToolName, `{"pluginHint":"scripted-calendar","commit":"`+pluginTestCommit+`"}`)); response.IsError {
		t.Fatalf("response = %+v", response)
	}
	if kept := rig.keptToolNames(t); !reflect.DeepEqual(kept, []string{"calendar__create_event", "calendar__list_calendars asks first"}) {
		t.Fatalf("kept %v", kept)
	}
}
