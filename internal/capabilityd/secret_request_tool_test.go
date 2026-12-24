package capabilityd

import (
	"encoding/json"
	"slices"
	"strings"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

const (
	requestTheGitHubSignIn  = `{"name":"github","purpose":"GitHub 로그인","bindingKind":"origin","bindingTarget":"https://github.com","plainFields":["아이디"],"secretFields":["비밀번호"]}`
	requestTheCompanyClient = `{"owner":"company","name":"oauth.example.com","purpose":"회사 OAuth 클라이언트","bindingKind":"host","bindingTarget":"oauth.example.com","plainFields":["client ID"],"secretFields":["client secret"]}`
)

func TestASecretIsAskedForOnAPageOfTheRequestersAndAnsweredOnlyHowItEnded(t *testing.T) {
	fixture := newHandoffFixture(t)

	target := handoffTargetOf(t, fixture.invoke(t, "secret_request", requestTheGitHubSignIn, askedIn("sample@example.com")))

	registration := fixture.relay.registered(t)
	requirement := registration.Requirement
	if registration.Place != theSecretPage || registration.HandoffID != target.HandoffID || requirement == nil {
		t.Fatalf("the relay was told %+v", registration)
	}
	if requirement.Name != "github" || requirement.BindingTarget != "https://github.com" || !slices.Equal(requirement.PlainFields, []string{"아이디"}) || !slices.Equal(requirement.SecretFields, []string{"비밀번호"}) {
		t.Fatalf("the page was asked for %+v", requirement)
	}

	fixture.relay.setStatus(relayHandoffDone)
	onTheHold := askedIn("sample@example.com")
	onTheHold["holdID"], onTheHold["taskRunID"] = "hold-1", "run-1"
	answered := fixture.invoke(t, "secret_request", strings.Replace(requestTheGitHubSignIn, "}", `,"handoff":"`+target.HandoffID+`"}`, 1), onTheHold)

	var result secretRequestResult
	if json.Unmarshal(answered.Result, &result) != nil || result.Ended != relayHandoffDone || result.Name != "github" {
		t.Fatalf("answered %+v", answered)
	}
	if strings.Contains(string(answered.Result), "비밀번호\":") {
		t.Fatalf("the answer carries more than how the page ended: %s", answered.Result)
	}
}

func TestTheSecretPageIsToldWhoseSecretItIs(t *testing.T) {
	fixture := newHandoffFixture(t)
	fixture.service.secrets = newSecretResolverRig(t).secrets

	handoffTargetOf(t, fixture.invoke(t, "secret_request", requestTheCompanyClient, askedIn(resolverTestAdministrator)))

	if requirement := fixture.relay.registered(t).Requirement; requirement == nil || requirement.Owner != companySecretOwner {
		t.Fatalf("the page was asked for %+v", requirement)
	}
}

func TestAMemberIsRefusedTheCompanysSecretBeforeAnyPageOpens(t *testing.T) {
	fixture := newHandoffFixture(t)
	fixture.service.secrets = newSecretResolverRig(t).secrets

	answered := fixture.invoke(t, "secret_request", requestTheCompanyClient, askedIn(resolverTestHolder))

	if answered.Outcome != capabilities.ToolOutcomeFailed || !strings.Contains(answered.Content, "only an administrator may enter") {
		t.Fatalf("a member asking for the company's secret was answered %+v", answered)
	}
	if _, isOpen := fixture.service.secretHandoffs.openFor(resolverTestHolder); isOpen || len(fixture.relay.registrations) != 0 {
		t.Fatalf("a page was handed over anyway: %+v", fixture.relay.registrations)
	}
}

func TestAnAnswerGivenBeforeTheSecretIsEnteredPutsTheSamePageBack(t *testing.T) {
	fixture := newHandoffFixture(t)
	target := handoffTargetOf(t, fixture.invoke(t, "secret_request", requestTheGitHubSignIn, askedIn("sample@example.com")))
	fixture.relay.setStatus(relayHandoffOpen)
	onTheHold := askedIn("sample@example.com")
	onTheHold["holdID"], onTheHold["taskRunID"] = "hold-1", "run-1"

	early := fixture.invoke(t, "secret_request", strings.Replace(requestTheGitHubSignIn, "}", `,"handoff":"`+target.HandoffID+`"}`, 1), onTheHold)
	again := handoffTargetOf(t, fixture.invoke(t, "secret_request", requestTheGitHubSignIn, askedIn("sample@example.com")))

	if !early.IsError || again.HandoffID != target.HandoffID || len(fixture.relay.registrations) != 1 {
		t.Fatalf("answered %+v, then put page %q to them in place of %q", early, again.HandoffID, target.HandoffID)
	}
}

func TestASecondSecretIsNotAskedForWhileTheFirstPageIsOpen(t *testing.T) {
	fixture := newHandoffFixture(t)
	handoffTargetOf(t, fixture.invoke(t, "secret_request", requestTheGitHubSignIn, askedIn("sample@example.com")))

	second := fixture.invoke(t, "secret_request", `{"name":"naver","purpose":"네이버 메일","bindingKind":"host","bindingTarget":"imap.naver.com:993","secretFields":["앱 비밀번호"]}`, askedIn("sample@example.com"))

	if second.Outcome != capabilities.ToolOutcomeFailed || !strings.Contains(second.Content, "github") || len(fixture.relay.registrations) != 1 {
		t.Fatalf("answered %+v after registering %+v", second, fixture.relay.registrations)
	}
}
