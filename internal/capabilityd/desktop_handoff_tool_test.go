package capabilityd

import (
	"encoding/json"
	"slices"
	"strings"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

const typeTheDiskPassword = `{"because":"secret","step":"디스크 암호를 입력해 주세요","app":"디스크 유틸리티"}`

func TestADesktopStepBringsItsAppForwardAndKeepsTheModelOffThatComputerUntilItEnds(t *testing.T) {
	fixture := newHandoffFixture(t)

	target := handoffTargetOf(t, fixture.invoke(t, "desktop_handoff", typeTheDiskPassword, askedIn("sample@example.com")))

	registration := fixture.relay.registered(t)
	if registration.Place != theRequestersDesktop || registration.Step != "디스크 암호를 입력해 주세요" || registration.App != "디스크 유틸리티" || registration.HandoffID != target.HandoffID {
		t.Fatalf("the relay was told %+v", registration)
	}
	if asked := fixture.relay.desktopWork; len(asked) != 1 || !slices.Equal(asked[0].Work.Arguments, []string{"launch", "--activate", "--headed", "--app", "디스크 유틸리티"}) {
		t.Fatalf("the requester's computer was asked %+v", asked)
	}
	if response := fixture.invoke(t, "desktop_read", `{"commands":[["list-apps"]]}`, askedIn("sample@example.com")); response.Outcome != capabilities.ToolOutcomeFailed || !strings.Contains(response.Content, "themselves") || len(fixture.relay.desktopWork) != 1 {
		t.Fatalf("the computer was read while the requester works on it: %+v", response)
	}

	fixture.relay.setStatus(relayHandoffDone)
	onTheHold := askedIn("sample@example.com")
	onTheHold["holdID"], onTheHold["taskRunID"] = "hold-1", "run-1"
	answered := fixture.invoke(t, "desktop_handoff", `{"because":"secret","step":"디스크 암호를 입력해 주세요","handoff":"`+target.HandoffID+`"}`, onTheHold)

	var result desktopHandoffResult
	if json.Unmarshal(answered.Result, &result) != nil || result.Ended != relayHandoffDone {
		t.Fatalf("answered %+v", answered)
	}
	if response := fixture.invoke(t, "desktop_read", `{"commands":[["list-apps"]]}`, askedIn("sample@example.com")); response.Outcome != capabilities.ToolOutcomeSucceeded {
		t.Fatalf("the computer is still kept from the model after the step ended: %+v", response)
	}
}

func TestADesktopStepOnAComputerThatIsAwayIsNotHandedOver(t *testing.T) {
	fixture := newHandoffFixture(t)
	fixture.relay.desktopAnswer = `{"status":503,"body":{"error":"this person has no desktop connected","reason":"not_connected"}}`

	response := fixture.invoke(t, "desktop_handoff", `{"because":"consent","step":"권한을 허용해 주세요"}`, askedIn("sample@example.com"))

	if response.Outcome != capabilities.ToolOutcomeFailed || !strings.Contains(response.Content, "desktop_unreachable") || len(fixture.relay.registrations) != 0 {
		t.Fatalf("answered %+v after registering %+v", response, fixture.relay.registrations)
	}
}
