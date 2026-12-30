package capabilityd

import (
	"encoding/json"
	"net/http"
	"net/url"
	"path/filepath"
	"reflect"
	"slices"
	"strings"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/box"
	"github.com/yeomyeonggeori/internkim/internal/externalplugin"
	"github.com/yeomyeonggeori/internkim/internal/externalplugin/externalplugintest"
)

const connectingRequester = "sample@example.com"

type connectionRig struct {
	*handoffFixture
	provider *externalplugintest.Provider
	record   *recordStandIn
	keeper   *recordingSecretKeeper
	keyring  box.Keyring
	app      *sharingAppStandIn
}

type recordOrNetwork struct {
	record *recordStandIn
}

func (transport recordOrNetwork) RoundTrip(request *http.Request) (*http.Response, error) {
	if strings.HasPrefix(request.URL.Path, "/record/api/tools/") || request.URL.Path == toolResultForgettingPath {
		return transport.record.roundTrip(request)
	}
	return http.DefaultTransport.RoundTrip(request)
}

func newConnectionRig(t *testing.T, clientSource string) *connectionRig {
	t.Helper()
	provider := externalplugintest.StartProvider(t, externalplugintest.ProviderScript{IsProtected: true})
	return newConnectionRigOf(t, clientSource, provider, aCompanyKeyring(t))
}

func newConnectionRigOf(t *testing.T, clientSource string, provider *externalplugintest.Provider, keyring box.Keyring) *connectionRig {
	t.Helper()
	fixture := newHandoffFixture(t)
	listed, installed := connectableCalendarAnswers(provider, clientSource)
	record := &recordStandIn{bodies: map[string][]string{}, answers: map[string]string{
		pluginListToolName:       listed,
		pluginServerGetToolName:  installed,
		secretDeleteToolName:     `{"result":{"owner":"requester","name":"calendar","purpose":"calendar","bindingKind":"host","bindingTarget":"127.0.0.1","plainFields":[],"secretFields":["refresh token"],"keptAt":"2026-12-17T00:00:00Z"}}`,
		toolResultForgettingPath: `{"taskRuns":2,"toolCalls":3,"modelExchanges":7}`,
	}}
	keeper := &recordingSecretKeeper{}
	fixture.service.HTTPClient = &http.Client{Transport: answeringDirectCallRedemption(recordOrNetwork{record: record})}
	fixture.service.secrets = keeper
	fixture.service.companyKeyring = func() (box.Keyring, error) { return keyring, nil }
	fixture.service.connectionHandoffs = &browserHandoffs{}
	app := putASharingAppBefore(t, &fixture.service, provider)
	return &connectionRig{handoffFixture: fixture, provider: provider, record: record, keeper: keeper, keyring: keyring, app: app}
}

func aCompanyKeyring(t *testing.T) box.Keyring {
	t.Helper()
	directory := t.TempDir()
	identity, errorValue := box.LoadOrCreateIdentity(filepath.Join(directory, "identity.json"))
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	keyring, errorValue := box.KeyringFor(identity, directory, "company-sample", identity.EncryptionPublicKey(), nil)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	return keyring
}

func connectableCalendarAnswers(provider *externalplugintest.Provider, clientSource string) (listed string, installed string) {
	server := installedServer{
		Name:                    "calendar",
		URL:                     provider.ServerURL(),
		Scopes:                  []string{"scripted.write"},
		AuthorizationParameters: []authorizationParameter{{Name: "access_type", Value: "offline"}},
		Authorization: &installedServerAuthorization{
			AuthorizationEndpoint: provider.Server.URL + externalplugintest.AuthorizationPath,
			TokenEndpoint:         provider.Server.URL + externalplugintest.TokenPath,
			RevocationEndpoint:    provider.Server.URL + externalplugintest.RevocationPath,
			ClientSource:          clientSource,
		},
	}
	answer, _ := json.Marshal(map[string]any{"result": installedExternalServer{Plugin: "scripted-calendar", Server: server, AcceptedTools: []acceptedExternalTool{}}})
	return `{"result":{"count":1,"plugins":[{"pluginID":"plugin-1","name":"scripted-calendar","servers":[{"name":"calendar","url":"` + provider.ServerURL() + `","scopes":["scripted.write"]}]}]}}`, string(answer)
}

func (rig *connectionRig) keepTheCompanysClient() {
	rig.keepACompanySecret(
		map[string]string{externalplugin.ClientIDFieldLabel: externalplugintest.ScriptedClientID},
		map[string]string{externalplugin.ClientSecretFieldLabel: externalplugintest.ScriptedClientSecret},
	)
}

func (rig *connectionRig) keepACompanySecret(plainFields map[string]string, secretFields map[string]string) {
	rig.keeper.kept = append(rig.keeper.kept, keptSecret{
		owner:        theCompanysOwn(pluginTestRequester),
		name:         "scripted oauth client",
		binding:      secretBinding{Kind: externalplugin.ClientBindingKind, Target: rig.provider.TokenEndpointHost()},
		plainFields:  plainFields,
		secretFields: secretFields,
	})
}

func (rig *connectionRig) keepTheRequestersGrant() {
	rig.keeper.kept = append(rig.keeper.kept, keptSecret{
		owner:        theRequestersOwn(connectingRequester),
		name:         "calendar",
		binding:      secretBinding{Kind: externalplugin.GrantBindingKind, Target: rig.provider.TokenEndpointHost()},
		plainFields:  map[string]string{},
		secretFields: map[string]string{externalplugin.RefreshTokenFieldLabel: "kept-refresh-token"},
	})
}

func (rig *connectionRig) resumeOnTheHold(t *testing.T, handoffID string) connectionRequestResult {
	t.Helper()
	onTheHold := askedIn(connectingRequester)
	onTheHold["holdID"], onTheHold["taskRunID"] = "hold-1", "run-1"
	answered := rig.invoke(t, connectionRequestToolName, `{"serverHint":"calendar","handoff":"`+handoffID+`"}`, onTheHold)
	var result connectionRequestResult
	if answered.IsError || json.Unmarshal(answered.Result, &result) != nil {
		t.Fatalf("answered %+v", answered)
	}
	if strings.Contains(string(answered.Result), externalplugintest.ScriptedRefreshToken) {
		t.Fatalf("the answer carries the grant: %s", answered.Result)
	}
	return result
}

func TestACompanysClientIsReadWhateverLanguageItsFieldsAreLabelledIn(t *testing.T) {
	rig := newConnectionRig(t, clientSourceEntered)
	rig.keepACompanySecret(
		map[string]string{"클라이언트 ID": externalplugintest.ScriptedClientID},
		map[string]string{"클라이언트 시크릿": externalplugintest.ScriptedClientSecret},
	)

	handoffTargetOf(t, rig.invoke(t, connectionRequestToolName, `{"serverHint":"calendar"}`, askedIn(connectingRequester)))

	address, errorValue := url.Parse(rig.relay.registered(t).Redirect.AuthorizationURL)
	if errorValue != nil || address.Query().Get("client_id") != externalplugintest.ScriptedClientID {
		t.Fatalf("the consent address names the client %q, %v", address, errorValue)
	}
}

func TestACompanySecretThatIsNoClientIsSaidToBeUnreadableInsteadOfMissing(t *testing.T) {
	rig := newConnectionRig(t, clientSourceEntered)
	rig.keepACompanySecret(map[string]string{}, map[string]string{"비밀번호": "sample-password"})

	answered := rig.invoke(t, connectionRequestToolName, `{"serverHint":"calendar"}`, askedIn(connectingRequester))

	if !answered.IsError || answered.ErrorCode != "client_unreadable" || !strings.Contains(answered.Message, "0 readable and 1 withheld") {
		t.Fatalf("answered %+v", answered)
	}
}

func TestAPersonConnectsTheirOwnAccountByConsentAndTheGrantIsKeptAsTheirSecret(t *testing.T) {
	rig := newConnectionRig(t, clientSourceEntered)
	rig.keepTheCompanysClient()

	target := handoffTargetOf(t, rig.invoke(t, connectionRequestToolName, `{"serverHint":"calendar"}`, askedIn(connectingRequester)))

	registration := rig.relay.registered(t)
	redirect := registration.Redirect
	if registration.Place != theConnectionPage || registration.HandoffID != target.HandoffID || redirect == nil {
		t.Fatalf("the relay was told %+v", registration)
	}
	if redirect.Server != "calendar" || redirect.Plugin != "scripted-calendar" || redirect.Host != rig.provider.TokenEndpointHost() || !reflect.DeepEqual(redirect.Scopes, []string{"scripted.write"}) {
		t.Fatalf("the page was asked to show %+v", redirect)
	}
	code, consent := rig.provider.Consent(t, redirect.AuthorizationURL)
	if consent.State != target.HandoffID || consent.ClientID != externalplugintest.ScriptedClientID || consent.RedirectURI != pluginTestAppURL+"/oauth/callback" || consent.Parameters.Get("access_type") != "offline" {
		t.Fatalf("the person consented to %+v", consent)
	}

	rig.relay.finishWithCode(code)
	if result := rig.resumeOnTheHold(t, target.HandoffID); result != (connectionRequestResult{Ended: relayHandoffDone, Server: "calendar"}) {
		t.Fatalf("answered %+v", result)
	}

	kept := rig.keeper.kept[len(rig.keeper.kept)-1]
	expected := keptSecret{
		owner:        theRequestersOwn(connectingRequester),
		name:         "calendar",
		binding:      secretBinding{Kind: externalplugin.GrantBindingKind, Target: rig.provider.TokenEndpointHost()},
		plainFields:  map[string]string{externalplugin.ClientIDFieldLabel: externalplugintest.ScriptedClientID},
		secretFields: map[string]string{externalplugin.RefreshTokenFieldLabel: externalplugintest.ScriptedRefreshToken},
	}
	if !reflect.DeepEqual(kept, expected) {
		t.Fatalf("kept %+v, want %+v", kept, expected)
	}
}

func (rig *connectionRig) connect(t *testing.T) externalplugintest.Consent {
	t.Helper()
	target := handoffTargetOf(t, rig.invoke(t, connectionRequestToolName, `{"serverHint":"calendar"}`, askedIn(connectingRequester)))
	code, consent := rig.provider.Consent(t, rig.relay.registered(t).Redirect.AuthorizationURL)
	rig.relay.finishWithCode(code)
	if result := rig.resumeOnTheHold(t, target.HandoffID); result.Ended != relayHandoffDone {
		t.Fatalf("answered %+v", result)
	}
	return consent
}

func TestAPersonWhoseCompanyHoldsNoClientConnectsAndDisconnectsThroughTheSharedOne(t *testing.T) {
	rig := newConnectionRig(t, clientSourceEntered)
	rig.app.shareAClient()

	consent := rig.connect(t)
	kept := rig.keeper.kept[len(rig.keeper.kept)-1]
	disconnected := disconnectedCalendar(t, rig)

	if consent.ClientID != sharedTestClientID || kept.plainFields[externalplugin.ClientIDFieldLabel] != sharedTestClientID || kept.secretFields[externalplugin.RefreshTokenFieldLabel] != externalplugintest.ScriptedRefreshToken {
		t.Fatalf("consented to %s and kept %+v", consent.ClientID, kept)
	}
	revoked := []externalplugintest.Revocation{{ClientID: sharedTestClientID, Token: externalplugintest.ScriptedRefreshToken}}
	if disconnected.Revocation != revocationRevoked || !reflect.DeepEqual(rig.provider.Revocations(), revoked) {
		t.Fatalf("answered %+v after the provider heard %+v", disconnected, rig.provider.Revocations())
	}
	asked := rig.app.askedPaths()
	if !slices.Contains(asked, sharedClientTokenPath) || !slices.Contains(asked, sharedClientRevocationPath) {
		t.Fatalf("the company app was asked only %v", asked)
	}
}

func TestACompanysOwnClientComesBeforeTheSharedOne(t *testing.T) {
	rig := newConnectionRig(t, clientSourceEntered)
	rig.app.shareAClient()
	rig.keepTheCompanysClient()

	consent := rig.connect(t)

	if consent.ClientID != externalplugintest.ScriptedClientID || len(rig.app.askedPaths()) != 0 {
		t.Fatalf("consented to %s after asking the company app %v", consent.ClientID, rig.app.askedPaths())
	}
}

func TestAnAnswerGivenBeforeTheConsentIsFinishedPutsTheSamePageBackAndKeepsWhatIsFinishedOnIt(t *testing.T) {
	rig := newConnectionRig(t, clientSourceEntered)
	rig.keepTheCompanysClient()
	target := handoffTargetOf(t, rig.invoke(t, connectionRequestToolName, `{"serverHint":"calendar"}`, askedIn(connectingRequester)))
	rig.relay.setStatus(relayHandoffOpen)
	onTheHold := askedIn(connectingRequester)
	onTheHold["holdID"], onTheHold["taskRunID"] = "hold-1", "run-1"

	early := rig.invoke(t, connectionRequestToolName, `{"serverHint":"calendar","handoff":"`+target.HandoffID+`"}`, onTheHold)
	again := handoffTargetOf(t, rig.invoke(t, connectionRequestToolName, `{"serverHint":"calendar"}`, askedIn(connectingRequester)))

	if !early.IsError || !strings.Contains(early.Content, connectionRequestToolName+" again") {
		t.Fatalf("answered %+v before the page was finished", early)
	}
	if again.HandoffID != target.HandoffID || len(rig.relay.registrations) != 1 {
		t.Fatalf("page %q was put to them in place of %q", again.HandoffID, target.HandoffID)
	}
	code, _ := rig.provider.Consent(t, rig.relay.registered(t).Redirect.AuthorizationURL)
	rig.relay.finishWithCode(code)
	if result := rig.resumeOnTheHold(t, target.HandoffID); result != (connectionRequestResult{Ended: relayHandoffDone, Server: "calendar"}) {
		t.Fatalf("answered %+v", result)
	}
}

func TestAPageOpenInOneConversationIsNotPutToThePersonInAnother(t *testing.T) {
	rig := newConnectionRig(t, clientSourceEntered)
	rig.keepTheCompanysClient()
	handoffTargetOf(t, rig.invoke(t, connectionRequestToolName, `{"serverHint":"calendar"}`, askedIn(connectingRequester)))
	elsewhere := askedIn(connectingRequester)
	elsewhere["conversationID"] = "conversation-2"

	answered := rig.invoke(t, connectionRequestToolName, `{"serverHint":"calendar"}`, elsewhere)

	if !strings.Contains(answered.Content, "already has a page open") || len(rig.relay.registrations) != 1 {
		t.Fatalf("answered %+v after registering %+v", answered, rig.relay.registrations)
	}
}

func TestAPageThePersonGaveUpIsReplacedByANewOne(t *testing.T) {
	rig := newConnectionRig(t, clientSourceEntered)
	rig.keepTheCompanysClient()
	first := handoffTargetOf(t, rig.invoke(t, connectionRequestToolName, `{"serverHint":"calendar"}`, askedIn(connectingRequester)))
	rig.relay.setStatus(relayHandoffAbandoned)

	second := handoffTargetOf(t, rig.invoke(t, connectionRequestToolName, `{"serverHint":"calendar"}`, askedIn(connectingRequester)))

	if second.HandoffID == first.HandoffID || len(rig.relay.registrations) != 2 {
		t.Fatalf("the page they gave up was put to them again: %+v", rig.relay.registrations)
	}
}

func TestAConsentBegunOnOneBoxIsFinishedOnAnotherOrAfterARestart(t *testing.T) {
	for _, finishing := range []struct {
		name       string
		finisherOf func(t *testing.T, begun *connectionRig) *connectionRig
	}{
		{name: "on another box of the company", finisherOf: func(t *testing.T, begun *connectionRig) *connectionRig {
			return newConnectionRigOf(t, clientSourceEntered, begun.provider, begun.keyring)
		}},
		{name: "after this box restarted", finisherOf: func(t *testing.T, begun *connectionRig) *connectionRig {
			restarted := newConnectionRigOf(t, clientSourceEntered, begun.provider, begun.keyring)
			restarted.relay = begun.relay
			restarted.service.Configuration.RelayBaseURL = begun.service.Configuration.RelayBaseURL
			return restarted
		}},
	} {
		t.Run(finishing.name, func(t *testing.T) {
			begun := newConnectionRig(t, clientSourceEntered)
			begun.keepTheCompanysClient()
			target := handoffTargetOf(t, begun.invoke(t, connectionRequestToolName, `{"serverHint":"calendar"}`, askedIn(connectingRequester)))
			code, _ := begun.provider.Consent(t, begun.relay.registered(t).Redirect.AuthorizationURL)

			finisher := finishing.finisherOf(t, begun)
			finisher.keepTheCompanysClient()
			finisher.relay.finishWithCode(code)

			if result := finisher.resumeOnTheHold(t, target.HandoffID); result != (connectionRequestResult{Ended: relayHandoffDone, Server: "calendar"}) {
				t.Fatalf("answered %+v", result)
			}
			if kept := finisher.keeper.kept[len(finisher.keeper.kept)-1]; kept.secretFields[externalplugin.RefreshTokenFieldLabel] != externalplugintest.ScriptedRefreshToken {
				t.Fatalf("kept %+v", kept)
			}
		})
	}
}

func TestAServerThatReadsTheClientDocumentIsConsentedToByThatDocumentsAddress(t *testing.T) {
	rig := newConnectionRig(t, clientSourceMetadataDocument)

	target := handoffTargetOf(t, rig.invoke(t, connectionRequestToolName, `{"serverHint":"calendar"}`, askedIn(connectingRequester)))
	code, consent := rig.provider.Consent(t, rig.relay.registered(t).Redirect.AuthorizationURL)
	rig.relay.finishWithCode(code)

	if consent.ClientID != pluginTestAppURL+"/oauth/client.json" {
		t.Fatalf("the person consented to client %s", consent.ClientID)
	}
	if result := rig.resumeOnTheHold(t, target.HandoffID); result.Ended != relayHandoffDone || len(rig.keeper.kept) != 1 {
		t.Fatalf("answered %+v and kept %+v", result, rig.keeper.kept)
	}
}

func TestAPersonWhoDeclinesIsAnsweredSoAndNothingIsKept(t *testing.T) {
	rig := newConnectionRig(t, clientSourceEntered)
	rig.keepTheCompanysClient()
	target := handoffTargetOf(t, rig.invoke(t, connectionRequestToolName, `{"serverHint":"calendar"}`, askedIn(connectingRequester)))

	rig.relay.setStatus(relayHandoffAbandoned)

	if result := rig.resumeOnTheHold(t, target.HandoffID); result != (connectionRequestResult{Ended: relayHandoffAbandoned, Server: "calendar"}) {
		t.Fatalf("answered %+v", result)
	}
	if len(rig.keeper.kept) != 1 {
		t.Fatalf("kept %+v", rig.keeper.kept)
	}
}

func TestNobodyIsSentToConsentWhileTheCompanyKeepsNoClientOrThisHostCannotKeepTheGrant(t *testing.T) {
	rig := newConnectionRig(t, clientSourceEntered)
	if response := rig.invoke(t, connectionRequestToolName, `{"serverHint":"calendar"}`, askedIn(connectingRequester)); response.ErrorCode != "client_missing" || !strings.Contains(response.Message, rig.provider.TokenEndpointHost()) {
		t.Fatalf("answered %+v", response)
	}

	rig.service.secrets = nil
	if response := rig.invoke(t, connectionRequestToolName, `{"serverHint":"calendar"}`, askedIn(connectingRequester)); response.ErrorCode != "secrets_unavailable" {
		t.Fatalf("answered %+v", response)
	}
	if len(rig.relay.registrations) != 0 {
		t.Fatalf("the relay was told %+v", rig.relay.registrations)
	}
}

func TestAServerNobodyInstalledOffersTheNearest(t *testing.T) {
	rig := newConnectionRig(t, clientSourceEntered)

	response := rig.invoke(t, connectionRequestToolName, `{"serverHint":"calender"}`, askedIn(connectingRequester))

	if response.ErrorCode != "interaction_required" || !strings.Contains(response.Message, "calendar (plugin scripted-calendar)") {
		t.Fatalf("answered %+v", response)
	}
}

const disconnectingPerson = "person-sample"

func disconnecting() map[string]string {
	return map[string]string{"requesterEmail": connectingRequester, "requesterPersonID": disconnectingPerson, "directCallID": directCallMadeByTheRequester}
}

func disconnectedCalendar(t *testing.T, rig *connectionRig) connectionDeleteResult {
	t.Helper()
	response := rig.invoke(t, connectionDeleteToolName, `{"serverHint":"calendar"}`, disconnecting())
	var result connectionDeleteResult
	if response.IsError || json.Unmarshal(response.Result, &result) != nil {
		t.Fatalf("answered %+v", response)
	}
	return result
}

func TestDisconnectingRevokesTheGrantAtTheProviderThenDeletesTheSecret(t *testing.T) {
	rig := newConnectionRig(t, clientSourceEntered)
	rig.keepTheCompanysClient()
	rig.keepTheRequestersGrant()

	result := disconnectedCalendar(t, rig)

	if result.Server != "calendar" || result.Revocation != revocationRevoked || result.RevocationRefusal != "" {
		t.Fatalf("answered %+v", result)
	}
	if revocations := rig.provider.Revocations(); !reflect.DeepEqual(revocations, []externalplugintest.Revocation{{ClientID: externalplugintest.ScriptedClientID, Token: "kept-refresh-token"}}) {
		t.Fatalf("revoked %+v", revocations)
	}
	if deleted := rig.record.calls(secretDeleteToolName); len(deleted) != 1 || !strings.Contains(deleted[0], `"input":{"owner":"requester","secretHint":"calendar"}`) {
		t.Fatalf("deleted %v", deleted)
	}
}

func TestDisconnectingAServerNeverConnectedDeletesNothing(t *testing.T) {
	rig := newConnectionRig(t, clientSourceEntered)
	rig.keepTheCompanysClient()

	response := rig.invoke(t, connectionDeleteToolName, `{"serverHint":"calendar"}`, disconnecting())

	if response.ErrorCode != "not_connected" || len(rig.record.calls(secretDeleteToolName)) != 0 || len(rig.provider.Revocations()) != 0 {
		t.Fatalf("answered %+v", response)
	}
}

func TestDisconnectingForgetsWhatThatServerAnsweredThePersonAndSaysHowMuch(t *testing.T) {
	rig := newConnectionRig(t, clientSourceEntered)
	rig.keepTheCompanysClient()
	rig.keepTheRequestersGrant()

	result := disconnectedCalendar(t, rig)

	if result.Forgotten != (forgottenToolResults{TaskRuns: 2, ToolCalls: 3, ModelExchanges: 7}) || result.ForgettingRefusal != "" {
		t.Fatalf("answered %+v", result)
	}
	asked := rig.record.calls(toolResultForgettingPath)
	if len(asked) != 1 {
		t.Fatalf("the ledger was asked %d times", len(asked))
	}
	var forgetting toolResultForgetting
	if json.Unmarshal([]byte(asked[0]), &forgetting) != nil || forgetting != (toolResultForgetting{RequesterPersonID: disconnectingPerson, ToolNamePrefix: "calendar__"}) {
		t.Fatalf("the ledger was asked to forget %s", asked[0])
	}
}

func TestADisconnectionTheLedgerCouldNotForgetSaysSoAndStillDeletesTheGrant(t *testing.T) {
	rig := newConnectionRig(t, clientSourceEntered)
	rig.keepTheCompanysClient()
	rig.keepTheRequestersGrant()
	delete(rig.record.answers, toolResultForgettingPath)

	result := disconnectedCalendar(t, rig)

	if result.Forgotten != (forgottenToolResults{}) || !strings.Contains(result.ForgettingRefusal, "the task ledger refused to forget") {
		t.Fatalf("answered %+v", result)
	}
	if deleted := rig.record.calls(secretDeleteToolName); len(deleted) != 1 {
		t.Fatalf("deleted %v", deleted)
	}
}
