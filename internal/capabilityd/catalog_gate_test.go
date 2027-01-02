package capabilityd

import (
	"bytes"
	"context"
	"encoding/json"
	"image"
	"image/png"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
	"github.com/yeomyeonggeori/internkim/pkg/capabilityprotocol"
)

// The gate over the tools the catalog offers. A case says what a valid call
// looks like and what the answer has to be.
//
// What a case can prove depends on where the tool is implemented, and saying so
// is the difference between a gate and a number. A tool whose rows live in the
// record is implemented on the plane, so a case here fakes the record's answer
// and proves the carrying: the route, the requester, the input, the shape that
// comes back. What the record itself does is proved by the plane's own suite —
// a 403 like internkim#1136 would never have failed a carrying case. A tool the
// device implements has nowhere else to be proved, so its case is the whole of
// it.
type gateCaseKind string

const (
	provesCarrying  gateCaseKind = "carrying"
	provesBehaviour gateCaseKind = "behaviour"
)

type catalogGateCase struct {
	kind gateCaseKind
	// the addresses this call reaches, and what each of them answers
	reaches map[gateBackend]*standingIn
	input   string
	// the call as it arrives, for a tool that needs more of it than an input:
	// the conversation it was asked in, the files it was handed
	arrives func(capabilities.ToolInvokeRequest) capabilities.ToolInvokeRequest
	expect  func(*testing.T, capabilities.ToolInvokeResponse)
}

func gateCases() map[string]catalogGateCase {
	return map[string]catalogGateCase{
		"task_board_get": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"task_board_get","result":{"tasks":[],"count":0,"unfinishedCount":0,"scope":"person","boardWeek":"2026-09-28","childProgress":[],"registeredLabels":{"businesses":[],"types":[],"sizes":[],"statuses":[]}}}`)},
			input:   `{"boardWeek":"2026-09-28"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"boardWeek":"2026-09-28"`)
			},
		},
		"task_period_list": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"task_period_list","result":{"tasks":[],"count":0,"unfinishedCount":0,"scope":"person","childProgress":[],"registeredLabels":{"businesses":[],"types":[],"sizes":[],"statuses":[]}}}`)},
			input:   `{"fromDate":"2026-09-28","toDate":"2026-10-11"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"childProgress":[]`)
			},
		},
		"task_report_get": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"task_report_get","result":{"weekCode":"26W40","weekStart":"2026-09-28","averageScore":104,"people":[]}}`)},
			input:   `{"date":"2026-09-30"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"averageScore":104`)
			},
		},
		"task_get": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"task_get","result":{"taskID":"task-1","content":"분기 계획 정리","note":"배경과 조건"}}`)},
			input:   `{"taskHint":"task-1"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"note":"배경과 조건"`)
			},
		},
		"task_relationship_get": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"task_relationship_get","result":{"taskID":"task-1","children":[{"taskID":"task-2","content":"초안 쓰기"}]}}`)},
			input:   `{"taskHint":"task-1"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"taskID":"task-2"`)
			},
		},
		"circle_list": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"circle_list","result":{"circles":[{"id":"finance","name":"재무","isDefault":true,"readableCategories":["F"],"memberIDs":[],"channelName":null,"channelID":null}]}}`)},
			input:   `{}`,
			expect:  func(t *testing.T, answered capabilities.ToolInvokeResponse) { expectSucceeded(t, answered) },
		},
		"circle_member_update": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"circle_member_update","result":{"saved":true}}`)},
			input:   `{"memberID":"62000000-0000-4000-8000-000000000001","circleIDs":["finance"]}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"saved":true`)
			},
		},
		"dataroom_links_get": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"dataroom_links_get","result":{"links":[],"shareableCircleIDs":["finance"],"downloadableCircleIDs":[]}}`)},
			input:   `{}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"shareableCircleIDs":["finance"]`)
			},
		},
		"dataroom_company_get": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"dataroom_company_get","result":{"profile":{"representative":"이샘플"},"metrics":[],"records":[]}}`)},
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"representative":"이샘플"`)
			},
		},
		"dataroom_preview_get": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"dataroom_preview_get","result":{"categories":[],"documents":[],"company":{"profile":{},"metrics":[],"records":[]},"viewer":null,"canDownload":false}}`)},
			input:   `{"circleID":"investor"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"canDownload":false`)
			},
		},
		"currency_list": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"currency_list","result":{"currencies":[{"code":"KRW","name":"South Korean Won"}]}}`)},
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"code":"KRW"`)
			},
		},
		"currency_conversion_get": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"currency_conversion_get","result":{"amount":{"amount":15000,"currency":"KRW"},"rate":1500,"asOf":"2026-10-06"}}`)},
			input:   `{"amount":10,"from":"USD","to":"KRW"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"rate":1500`)
			},
		},
		"dataroom_link_add": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"dataroom_link_add","result":{"linkID":"62000000-0000-4000-8000-000000000001","url":"https://space.example.test/share/links/62000000-0000-4000-8000-000000000001","accessCode":"123456"}}`)},
			input:   `{"circleID":"finance","label":"Sample financial review"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"accessCode":"123456"`)
			},
		},
		"dataroom_link_delete": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"dataroom_link_delete","result":{"saved":true}}`)},
			input:   `{"linkID":"62000000-0000-4000-8000-000000000001"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"saved":true`)
			},
		},
		"dataroom_get": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"dataroom_get","result":{"categories":[],"shares":[],"canManage":false}}`)},
			input:   `{}`,
			expect:  func(t *testing.T, answered capabilities.ToolInvokeResponse) { expectSucceeded(t, answered) },
		},
		"dataroom_category_update": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"dataroom_category_update","result":{"saved":true}}`)},
			input:   `{"code":"FZ","parent":"F","slug":"custom","name":"Custom","nameKO":"추가","description":"Sample finance records."}`,
			expect:  func(t *testing.T, answered capabilities.ToolInvokeResponse) { expectSucceeded(t, answered) },
		},
		"dataroom_field_update": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"dataroom_field_update","result":{"saved":true}}`)},
			input:   `{"kind":"profile","field":"capital","categoryCode":"CO"}`,
			expect:  func(t *testing.T, answered capabilities.ToolInvokeResponse) { expectSucceeded(t, answered) },
		},
		"dataroom_field_name_update": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"dataroom_field_name_update","result":{"saved":true}}`)},
			input:   `{"kind":"metric","field":"installedUnits","name":"Installed units","nameKO":"누적 설치 대수"}`,
			expect:  func(t *testing.T, answered capabilities.ToolInvokeResponse) { expectSucceeded(t, answered) },
		},
		"circle_channel_add": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"circle_channel_add","result":{"saved":true}}`)},
			input:   `{"circleID":"finance","name":"재무"}`,
			expect:  func(t *testing.T, answered capabilities.ToolInvokeResponse) { expectSucceeded(t, answered) },
		},
		"circle_channel_delete": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"circle_channel_delete","result":{"saved":true}}`)},
			input:   `{"circleID":"finance","name":"재무"}`,
			expect:  func(t *testing.T, answered capabilities.ToolInvokeResponse) { expectSucceeded(t, answered) },
		},
		"circle_update": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"circle_update","result":{"saved":true}}`)},
			input:   `{"id":"custom","name":"Custom","readableCategories":["FS"]}`,
			expect:  func(t *testing.T, answered capabilities.ToolInvokeResponse) { expectSucceeded(t, answered) },
		},
		"calendar_subscription_get": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"calendar_subscription_get","result":{"registered":true}}`)},
			input:   `{}`,
			expect:  func(t *testing.T, answered capabilities.ToolInvokeResponse) { expectSucceeded(t, answered) },
		},
		"calendar_subscription_add": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"calendar_subscription_add","result":{"address":"https://calendar.example.test/calendar/feed/sample.ics"}}`)},
			input:   `{}`,
			expect:  func(t *testing.T, answered capabilities.ToolInvokeResponse) { expectSucceeded(t, answered) },
		},
		"calendar_subscription_delete": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"calendar_subscription_delete","result":{"deleted":true}}`)},
			input:   `{}`,
			expect:  func(t *testing.T, answered capabilities.ToolInvokeResponse) { expectSucceeded(t, answered) },
		},
		"dataroom_publication_update": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"dataroom_publication_update","result":{"field":"slogan","isPublic":true}}`)},
			input:   `{"field":"slogan","isPublic":true}`,
			expect:  func(t *testing.T, answered capabilities.ToolInvokeResponse) { expectSucceeded(t, answered) },
		},
		"company_document_classify": {
			kind:    provesBehaviour,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"categoryCode":"FS"}`)},
			input:   `{"title":"Statement","text":"Annual financial statements."}`,
			expect:  func(t *testing.T, answered capabilities.ToolInvokeResponse) { expectSucceeded(t, answered) },
		},
		"schedule_list": {
			kind: provesBehaviour,
			reaches: map[gateBackend]*standingIn{
				admindOverTheSocket: answering(`{"schedules":[{"scheduleID":"schedule-1","taskInstruction":"prepare the daily report","cadence":"cron","kind":"cron","status":"failed"}],"totalCount":1}`),
			},
			input: `{"status":"failed","limit":1}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"scheduleID":"schedule-1"`)
				expectResultHolds(t, answered, `"status":"failed"`)
			},
		},
		"schedule_create": {
			kind: provesBehaviour,
			reaches: map[gateBackend]*standingIn{
				admindOverTheSocket: answering(aWrittenSchedule),
			},
			input:   `{"taskInstruction":"주간 보고서를 정리해 올린다","kind":"cron","cronExpression":"0 9 * * 1","repeatPolicy":"unbounded"}`,
			arrives: inAChannel,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"scheduleID":"schedule-1"`)
			},
		},
		"schedule_update": {
			kind: provesBehaviour,
			reaches: map[gateBackend]*standingIn{
				admindOverTheSocket: answering(aWrittenSchedule),
			},
			input: `{"scheduleHint":"주간 보고","intervalSecond":3600}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"nextRunAt":"2026-09-21T00:00:00Z"`)
			},
		},
		"host_handoff_list": {
			kind:    provesBehaviour,
			reaches: map[gateBackend]*standingIn{relayOverHTTP: answering(`{"handoffs":[{"handoffID":"handoff-1","kind":"desktop","step":"allow screen recording","subject":"Finder","expiresAt":"2026-12-31T03:00:00.000Z","pageURL":"https://intern.example.com/handoff/handoff-1","canBeMarkedDone":true}]}`)},
			input:   `{}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"handoffID":"handoff-1"`)
			},
		},
		"host_handoff_update": {
			kind:    provesBehaviour,
			reaches: map[gateBackend]*standingIn{relayOverHTTP: answering(`{"handoffID":"handoff-1","outcome":"done"}`)},
			input:   `{"handoffID":"handoff-1","outcome":"done"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"outcome":"done"`)
			},
		},
		"host_computer_list": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"host_computer_list","result":{"computers":[{"computerID":"computer-1","name":"sample-office","shortID":"c3d4","site":"본사","state":"ready","lastSeenAt":"2026-12-30T00:00:00Z","companyDataShare":1,"isCloudKim":false}],"newestBackupAt":null,"modelsPaidBy":"subscription","connectionFile":{"isIssued":true,"lastSeenAt":null}}}`)},
			input:   `{}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"state":"ready"`)
			},
		},
		"host_computer_update": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"host_computer_update","result":{"computerID":"computer-1","name":"sample-office","shortID":"c3d4","site":"본사","state":"ready","lastSeenAt":"2026-12-30T00:00:00Z","companyDataShare":1,"isCloudKim":false}}`)},
			input:   `{"computerHint":"sample-office","site":"본사"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"site":"본사"`)
			},
		},
		"host_computer_delete": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"host_computer_delete","result":{"computerID":"computer-1","name":"sample-office","remainingCount":1}}`)},
			input:   `{"computerHint":"sample-office"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"remainingCount":1`)
			},
		},
		"host_run_content_request": {
			kind: provesBehaviour,
			reaches: map[gateBackend]*standingIn{
				admindOverTheSocket: answering(`{"taskRunID":"run-1","state":"requested","isChanged":true,"requesterEmail":"member@example.com","readerEmail":"admin@example.com"}`),
			},
			input: `{"taskRunID":"run-1"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"state":"requested"`)
			},
		},
		"host_run_content_decide": {
			kind: provesBehaviour,
			reaches: map[gateBackend]*standingIn{
				admindOverTheSocket: answering(`{"taskRunID":"run-1","state":"shared","isChanged":true,"requesterEmail":"member@example.com","readerEmail":"admin@example.com"}`),
			},
			input: `{"taskRunID":"run-1","readerPersonID":"person-2","isShared":true}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"state":"shared"`)
			},
		},
		"host_run_stop": {
			kind: provesBehaviour,
			reaches: map[gateBackend]*standingIn{
				admindOverTheSocket: answering(`{"taskRunID":"run-1","isStopped":true}`),
			},
			input: `{"taskRunID":"run-1"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"isStopped":true`)
			},
		},
		"host_run_list": {
			kind: provesBehaviour,
			reaches: map[gateBackend]*standingIn{
				admindOverTheSocket: answering(aRunPage),
			},
			input: `{"status":"waiting_approval"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"permission":"delete"`)
				expectResultHolds(t, answered, `"totalCount":1`)
			},
		},
		"host_run_get": {
			kind: provesBehaviour,
			reaches: map[gateBackend]*standingIn{
				admindOverTheSocket: answering(aRunHoldingACall),
			},
			input: `{"taskRunID":"run-1"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"input":"{\"taskHint\":\"지난 보고서\"}"`)
				expectResultHolds(t, answered, `"isOwn":true`)
			},
		},
		"host_run_approve": {
			kind: provesBehaviour,
			reaches: map[gateBackend]*standingIn{
				admindOverTheSocket: answeringPerCall(answeringAHeldCallAndItsApproval),
			},
			input:   `{"taskRunID":"run-1","holdID":"hold-1","decision":"approve"}`,
			arrives: asTheRequesterWhoMayDelete,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"status":"running"`)
			},
		},
		"host_run_retry": {
			kind: provesBehaviour,
			reaches: map[gateBackend]*standingIn{
				admindOverTheSocket: answering(`{"taskRunID":"run-2","status":"planned"}`),
			},
			input: `{"taskRunID":"run-1"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"taskRunID":"run-2"`)
			},
		},
		"host_run_delete": {
			kind: provesBehaviour,
			reaches: map[gateBackend]*standingIn{
				admindOverTheSocket: answering(`{"taskRunID":"run-1","status":"deleted"}`),
			},
			input: `{"taskRunID":"run-1"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"status":"deleted"`)
			},
		},
		"memory_fact_list": {
			kind: provesBehaviour,
			reaches: map[gateBackend]*standingIn{
				admindOverTheSocket: answering(aFactPage),
			},
			input: `{"scopeType":"circle"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"content":"회의는 화요일에 한다"`)
				expectResultHolds(t, answered, `"totalCount":1`)
			},
		},
		"memory_fact_delete": {
			kind: provesBehaviour,
			reaches: map[gateBackend]*standingIn{
				admindOverTheSocket: answering(`{"forgottenFactIDs":["fact-1"]}`),
			},
			input: `{"factIDs":["fact-1"]}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"factIDs":["fact-1"]`)
			},
		},
		"persona_skill_list": {
			kind: provesBehaviour,
			reaches: map[gateBackend]*standingIn{
				admindOverTheSocket: answering(aSkillInventory),
			},
			input: `{"limit":1}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"totalCount":3`)
				expectResultHolds(t, answered, `"nextCursor"`)
			},
		},
		"persona_learned_skill_get": {
			kind: provesBehaviour,
			reaches: map[gateBackend]*standingIn{
				admindOverTheSocket: answering(threeVersionsOfALearnedSkill),
			},
			input: `{"id":"skill-1"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"version":3`)
			},
		},
		"schedule_delete": {
			kind: provesBehaviour,
			reaches: map[gateBackend]*standingIn{
				admindOverTheSocket: answering(`{"scheduleIDs":["schedule-1"],"deleted":[{"scheduleID":"schedule-1","description":"주간 보고"}]}`),
			},
			input: `{"scheduleHints":["schedule-1"]}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"scheduleIDs":["schedule-1"]`)
			},
		},
		"host_session_stop": {
			kind: provesBehaviour,
			reaches: map[gateBackend]*standingIn{
				admindOverTheSocket: answering(`{"stoppedRunCount":2}`),
			},
			input: `{"conversationID":"direct-1","threadRootID":"root-1"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"stoppedRunCount":2`)
			},
		},
		"schedule_cancel": {
			kind: provesBehaviour,
			reaches: map[gateBackend]*standingIn{
				admindOverTheSocket: answering(`{"scheduleIDs":["schedule-1"],"cancelled":[{"scheduleID":"schedule-1","description":"주간 보고"}]}`),
			},
			input: `{"scheduleHints":["주간 보고"]}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"scheduleID":"schedule-1"`)
			},
		},
		"message_context": {
			kind:    provesBehaviour,
			reaches: reachingTheMessenger(answering(`{"pubkeyHex":"bot-1","name":"internkim"}`)),
			input:   `{}`,
			arrives: inAChannel,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"channelName":"전사-공지"`)
				expectResultHolds(t, answered, `"platform":"buzz"`)
			},
		},
		"desktop_read": {
			kind:    provesBehaviour,
			reaches: map[gateBackend]*standingIn{relayOverHTTP: answeringPerCall(stationAnswering(`{"ok":true,"command":"list-apps","data":{"apps":[{"name":"Finder"}]}}`))},
			input:   `{"commands":[["list-apps"]]}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, "Finder")
			},
		},
		"desktop_act": {
			kind:    provesBehaviour,
			reaches: map[gateBackend]*standingIn{relayOverHTTP: answeringPerCall(stationAnswering(`{"ok":true,"command":"click","data":{"action":"click"}}`))},
			input:   `{"commands":[["click","@s8f3k2p9:e4"]]}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `\"action\":\"click\"`)
			},
		},
		"desktop_run": {
			kind:    provesBehaviour,
			reaches: map[gateBackend]*standingIn{relayOverHTTP: answering(`{"requestID":"desk-3","status":200,"body":{"requestID":"desk-3","exitCode":0,"stdout":"98609\n","stderr":""}}`)},
			input:   `{"command":"sqlite3 -readonly ~/Library/Messages/chat.db 'select count(*) from message'"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"exitCode":0`)
				expectResultHolds(t, answered, "98609")
			},
		},
		"browser_read": {
			kind:    provesBehaviour,
			reaches: map[gateBackend]*standingIn{browserAsACommand: runningTheBrowser()},
			input:   `{"commands":[["snapshot"],["screenshot"]]}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, "[ref=e1]")
				expectResultHolds(t, answered, `"contentType":"image/png"`)
			},
		},
		"browser_act": {
			kind:    provesBehaviour,
			reaches: map[gateBackend]*standingIn{browserAsACommand: runningTheBrowser()},
			input:   `{"commands":[["open","https://example.test/"],["fill","@e2","분기 보고서"],["click","@e1"]]}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, "[3 of 3]")
				expectResultHolds(t, answered, "the screen after the last act")
			},
		},
		"artifact_review": {
			kind: provesBehaviour,
			reaches: map[gateBackend]*standingIn{
				workspaceOnDisk: holdingFiles(map[string]string{"shared/reports/shot.png": "a rendered page"}),
				openRouterOverHTTP: answeringPerCall(func(*http.Request) (int, string) {
					return http.StatusOK, `{"id":"gate","model":"gate-model","choices":[{"index":0,"finish_reason":"stop","message":{"role":"assistant","content":"{\"passed\": true, \"issues\": [], \"acceptedWarnings\": [\"여백이 조금 넓습니다\"], \"summary\": \"의도대로 보입니다.\"}"}}]}`
				})},
			input: `{"artifactKind":"deck","intent":"3분기 실적을 한 장으로","rubric":"숫자가 읽히는가","evidence":[{"role":"rendered","path":"/workspace/shared/reports/shot.png","mimeType":"image/png","label":"1쪽"}]}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"passed": true`)
			},
		},
		"image_generate": {
			kind: provesBehaviour,
			reaches: map[gateBackend]*standingIn{
				workspaceOnDisk:    holdingFiles(map[string]string{}),
				openRouterOverHTTP: answering(`{"choices":[{"message":{"content":"","images":[{"image_url":{"url":"data:image/png;base64,iVBORw0KGgo="}}]}}]}`),
			},
			input: `{"prompt":"파란 배경 위의 흰 로고","path":"/workspace/shared/logo.png"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"devicePath":"/workspace/shared/logo.png"`)
				expectResultHolds(t, answered, `"contentBase64":"iVBORw0KGgo="`)
			},
		},
		"web_search": {
			kind: provesBehaviour,
			reaches: map[gateBackend]*standingIn{openRouterOverHTTP: answeringPerCall(func(*http.Request) (int, string) {
				return http.StatusOK, `{"id":"gate","model":"gate-model","choices":[{"index":0,"finish_reason":"stop","message":{"role":"assistant","content":"{\"provider\": \"openrouter\", \"query\": \"새 세법 개정안\", \"answer\": \"세법 개정안은 이렇게 바뀌었습니다.\", \"results\": [{\"title\": \"세법 개정\", \"url\": \"https://example.test/tax\", \"snippet\": \"바뀐 것\"}]}"}}]}`
			})},
			input: `{"query":"새 세법 개정안"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"query":"새 세법 개정안"`)
				expectResultHolds(t, answered, "example.test/tax")
			},
		},
		"message_search": {
			kind: provesBehaviour,
			reaches: reachingTheMessengerWithNames(answering(
				`{"channelID":"channel-1","candidates":[{"messageID":"post-1","channelID":"channel-1","text":"분기 보고 올립니다","authorPubkeyHex":"person-1","createdAt":1788000000000,"deletable":true}]}`)),
			input:   `{"queries":["분기"]}`,
			arrives: inAChannel,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, "post-1")
			},
		},
		"message_send": {
			kind:    provesBehaviour,
			reaches: reachingTheMessenger(answering(`{"messageID":"post-2","channelID":"channel-1"}`)),
			input:   `{"targetType":"currentChannel","message":"덱 다 됐습니다"}`,
			arrives: inAChannel,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, "post-2")
			},
		},
		"message_update": {
			kind: provesBehaviour,
			reaches: reachingTheMessenger(answeringPerCall(func(request *http.Request) (int, string) {
				// An edit reads the message's current text back before it
				// applies the quoted span, so the search answers first.
				if strings.HasSuffix(request.URL.Path, "/message.search") {
					return http.StatusOK, `{"channelID":"channel-1","candidates":[{"messageID":"post-1","channelID":"channel-1","text":"9월 1일로 옮깁니다","editable":true}]}`
				}
				return http.StatusOK, `{"messageID":"post-1"}`
			})),
			input:   `{"messageID":"post-1","oldText":"9월 1일","newText":"9월 2일"}`,
			arrives: inAChannel,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, "post-1")
			},
		},
		"message_delete": {
			kind:    provesBehaviour,
			reaches: reachingTheMessenger(chatdHolding(chatdMessageSearchCandidate{MessageID: "post-1"})),
			input:   `{"messageIDs":["post-1"]}`,
			arrives: inAChannel,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, "post-1")
			},
		},
		"message_question_answer": {
			kind:    provesBehaviour,
			reaches: reachingAMessageAsTheRequester(expenseQuestion),
			input:   `{"messageID":"question-1","optionHint":"approve"}`,
			arrives: func(arriving capabilities.ToolInvokeRequest) capabilities.ToolInvokeRequest {
				arriving.Context.OrderedBy = capabilities.OrderedByRequester
				return arriving
			},
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"optionLabel":"승인"`)
			},
		},
		"message_attachment_download": {
			kind:    provesBehaviour,
			reaches: reachingAMessageAsTheRequester(messageWithTwoFiles),
			input:   `{"messageID":"post-1","fileName":"견적서.pdf"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"downloadURL":"http://store.test/signed"`)
			},
		},
		"message_reaction_add": {
			kind:    provesBehaviour,
			reaches: reachingTheMessengerAsTheRequester(),
			input:   `{"messageID":"post-1","emoji":"+1"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"messageID":"post-1"`)
			},
		},
		"message_reaction_delete": {
			kind:    provesBehaviour,
			reaches: reachingTheMessengerAsTheRequester(),
			input:   `{"messageID":"post-1","emoji":"+1"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"emoji":"+1"`)
			},
		},
		"conversation_hide": {
			kind:    provesBehaviour,
			reaches: reachingTheMessengerAsTheRequester(),
			input:   `{"personHint":"박예시"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"isHidden":true`)
			},
		},
		"conversation_reveal": {
			kind:    provesBehaviour,
			reaches: reachingTheMessengerAsTheRequester(),
			input:   `{"personHint":"박예시"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"isHidden":false`)
			},
		},
		"conversation_list": {
			kind:    provesBehaviour,
			reaches: reachingTheMessengerAsTheRequester(),
			input:   `{}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `{"conversationID":"channel-1","kind":"channel","name":"전사-공지","visibility":"open"}`)
				expectResultHolds(t, answered, `"totalCount":1`)
			},
		},
		"channel_list": {
			kind:    provesBehaviour,
			reaches: reachingTheMessengerAsTheRequester(),
			input:   `{}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `{"channelID":"channel-2","name":"open-room","isMember":false,"visibility":"open"}`)
				expectResultHolds(t, answered, `{"channelID":"channel-1","name":"전사-공지","isMember":true,"visibility":"open"}`)
				expectResultHolds(t, answered, `"totalCount":2`)
			},
		},
		"channel_get": {
			kind:    provesBehaviour,
			reaches: reachingTheMessengerAsTheRequester(),
			input:   `{"channelHint":"전사-공지"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"isMember":true,"ownRole":"member"`)
			},
		},
		"message_inbox_list": {
			kind:    provesBehaviour,
			reaches: reachingTheMessengerAsTheRequester(),
			input:   `{}`,
			arrives: orderedByTheRequester,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"conversationName":"전사-공지","messageID":"post-1"`)
			},
		},
		"message_emoji_list": {
			kind:    provesBehaviour,
			reaches: reachingTheMessengerAsTheRequester(),
			input:   `{}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `{"name":"ship-it"}`)
			},
		},
		"conversation_mark": {
			kind:    provesBehaviour,
			reaches: reachingTheRelayAsTheRequester(),
			input:   `{"channelName":"전사-공지"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `{"conversationID":"channel-1","isRead":true}`)
			},
		},
		"channel_add": {
			kind:    provesBehaviour,
			reaches: reachingTheMessengerAsTheRequester(),
			input:   `{"name":"launch","visibility":"private","personHints":["박예시"]}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"channelID":"channel-9"`)
			},
		},
		"channel_join": {
			kind:    provesBehaviour,
			reaches: reachingTheMessengerAsTheRequester(),
			input:   `{"channelHint":"#open-room"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"channelID":"channel-2"`)
			},
		},
		"channel_leave": {
			kind:    provesBehaviour,
			reaches: reachingTheMessengerAsTheRequester(),
			input:   `{"channelHint":"전사-공지"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"channelID":"channel-1"`)
			},
		},
		"channel_delete": {
			kind:    provesBehaviour,
			reaches: reachingTheChannelArchiveAsTheRequester(),
			input:   `{"channelHint":"channel-1"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"channelID":"channel-1"`)
			},
		},
		"channel_update": {
			kind:    provesBehaviour,
			reaches: reachingTheMessengerAsTheRequester(),
			input:   `{"channelHint":"전사-공지","name":"#전사-안내","visibility":"private"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"channelName":"전사-안내"`)
			},
		},
		"channel_archive": {
			kind:    provesBehaviour,
			reaches: reachingTheChannelArchiveAsTheRequester(),
			input:   `{"channelHint":"전사-공지"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"channelID":"channel-1"`)
			},
		},
		"channel_restore": {
			kind:    provesBehaviour,
			reaches: reachingTheChannelArchiveAsTheRequester(),
			input:   `{"channelHint":"지난-행사"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"channelID":"channel-7"`)
			},
		},
		"channel_member_add": {
			kind:    provesBehaviour,
			reaches: reachingTheMessengerAsTheRequester(),
			input:   `{"channelHint":"전사-공지","personHints":["박예시"]}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"channelID":"channel-1"`)
			},
		},
		"channel_member_delete": {
			kind:    provesBehaviour,
			reaches: reachingTheMessengerAsTheRequester(),
			input:   `{"channelHint":"전사-공지","personHint":"박예시"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"channelID":"channel-1"`)
			},
		},
		"channel_owner_add": {
			kind:    provesBehaviour,
			reaches: reachingTheMessengerAsTheRequester(),
			input:   `{"channelHint":"전사-공지","personHint":"박예시"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"channelID":"channel-1"`)
			},
		},
		"channel_owner_update": {
			kind:    provesBehaviour,
			reaches: reachingTheMessengerAsTheRequester(),
			input:   `{"channelHint":"전사-공지","personHint":"박예시"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"channelID":"channel-1"`)
			},
		},
		"leave_list": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"leave_list","result":{"count":1,"scope":"person","personID":"p1","personName":"이샘플","statusFilter":"approved","registeredKinds":["연차"],"leave":[{"leaveID":"l1","personID":"p1","person":"이샘플","kindID":"annual","kind":"연차","days":2,"status":"approved","isPaid":true,"isDeducted":true,"startDate":"2026-09-01","endDate":"2026-09-02","startsAt":"2026-08-31T15:00:00Z","endsAt":"2026-09-02T15:00:00Z","note":null}]}}`)},
			input:   `{"status":"approved"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"count":1`)
			},
		},
		"document_read": {
			kind:    provesBehaviour,
			reaches: map[gateBackend]*standingIn{converterAsACommand: answering(`{"content":"# 3분기 보고\n\n지출은 이렇게 되었습니다."}`)},
			input:   `{"path":"shared/reports/q3.md"}`,
			arrives: func(arriving capabilities.ToolInvokeRequest) capabilities.ToolInvokeRequest {
				arriving.Transport.WorkspaceFile = &capabilities.WorkspaceFile{
					WorkspacePath: "shared/reports/q3.md",
					Filename:      "q3.md",
					ContentBase64: "IyAz67aE6riwIOuztOqzoAoK7KeA7Lac7J2AIOydtOugh+qyjCDrkJjsl4jsirXri4jri6QuCg==",
					SHA256:        "d7c030e5d5e46e721000a0fbbd93944deadfae6572ae013387544dec30864c39",
				}
				return arriving
			},
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, "3분기 보고")
			},
		},
		"image_read": {
			kind:    provesBehaviour,
			reaches: map[gateBackend]*standingIn{},
			input:   `{"path":"shared/reports/q3.png"}`,
			arrives: func(arriving capabilities.ToolInvokeRequest) capabilities.ToolInvokeRequest {
				arriving.Transport.WorkspaceFile = &capabilities.WorkspaceFile{
					WorkspacePath: "shared/reports/q3.png",
					Filename:      "q3.png",
					ContentBase64: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAACAAEA",
					SHA256:        "58ac0dfd8909f6d06eec8b91cc318c4761b315db23aff59f439c27d29afd2df5",
				}
				return arriving
			},
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, "q3.png")
			},
		},
		"leave_balance": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"leave_balance","result":{"scope":"person","year":2026,"count":1,"balances":[{"personID":"p1","personName":"이샘플","grantedDays":15,"remainingDays":13,"usedDays":2,"tracking":"managed"}]}}`)},
			input:   `{"year":2026}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"remainingDays":13`)
			},
		},
		"leave_working_days_get": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"leave_working_days_get","result":{"days":2,"workingDates":["2026-10-02","2026-10-05"],"excludedDates":[{"date":"2026-10-03","reason":"holiday"}]}}`)},
			input:   `{"from":"2026-10-02","to":"2026-10-05"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"days":2`)
			},
		},
		"leave_grant_set": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"leave_grant_set","result":{"personID":"p1","personName":"이샘플","grantedDays":18,"remainingDays":16,"usedDays":2,"tracking":"managed"}}`)},
			input:   `{"personHint":"이샘플","days":18}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"grantedDays":18`)
			},
		},
		"leave_return_early": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"leave_return_early","result":{"shortened":true,"leaveID":"l1","endsAt":"2026-09-01T04:00:00Z","days":0.5}}`)},
			input:   `{"location":"사무실"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"shortened":true`)
			},
		},
		"leave_request": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"leave_request","result":{"leaveID":"l2","personID":"p1","person":"이샘플","kindID":"annual","kind":"연차","days":1,"status":"approved","isPaid":true,"isDeducted":true,"startDate":"2026-09-04","endDate":"2026-09-04","startsAt":"2026-09-03T15:00:00Z","endsAt":"2026-09-04T15:00:00Z","note":null}}`)},
			input:   `{"kind":"연차","startsAt":"2026-09-04","endsAt":"2026-09-04","days":1}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"status":"approved"`)
			},
		},
		"leave_update": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"leave_update","result":{"leaveID":"l2","personID":"p1","person":"이샘플","kindID":"annual","kind":"연차","days":1,"status":"requested","isPaid":true,"isDeducted":true,"startDate":"2026-09-04","endDate":"2026-09-04","startsAt":"2026-09-03T15:00:00Z","endsAt":"2026-09-04T15:00:00Z","note":null}}`)},
			input:   `{"leaveHint":"l2","startsAt":"2026-09-04","endsAt":"2026-09-04"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"startDate":"2026-09-04"`)
			},
		},
		"leave_delete": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"leave_delete","result":{"leaveID":"l2","personID":"p1","person":"이샘플","kindID":"annual","kind":"연차","days":1,"status":"requested","isPaid":true,"isDeducted":true,"startDate":"2026-09-04","endDate":"2026-09-04","startsAt":"2026-09-03T15:00:00Z","endsAt":"2026-09-04T15:00:00Z","note":null}}`)},
			input:   `{"leaveHint":"l2"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"leaveID":"l2"`)
			},
		},
		"leave_decide": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"leave_decide","result":{"leaveID":"l2","personID":"p1","person":"이샘플","kindID":"annual","kind":"연차","days":1,"status":"approved","isPaid":true,"isDeducted":true,"startDate":"2026-09-04","endDate":"2026-09-04","startsAt":"2026-09-03T15:00:00Z","endsAt":"2026-09-04T15:00:00Z","note":null}}`)},
			input:   `{"leaveHint":"이샘플 · 연차 · 2026-09-04","decision":"approved"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"status":"approved"`)
			},
		},
		"attendance_work_status_get": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"attendance_work_status_get","result":{"period":"week","periodStart":"2026-08-24","periodEnd":"2026-08-30","count":1,"totalCount":1,"people":[{"personID":"p1","person":"이샘플","workedMinutes":1080}]}}`)},
			input:   `{"period":"week"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"workedMinutes":1080`)
			},
		},
		"attendance_list": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"attendance_list","result":{"scope":"person","personID":"p1","personName":"이샘플","from":"2026-08-02","to":"2026-09-01","serverTime":"2026-09-01T00:02:00Z","backdatedAfterMinutes":4320,"count":1,"totalCount":1,"attendance":[{"eventID":"a1","personID":"p1","person":"이샘플","kind":"clock_in","date":"2026-09-01","time":"09:02","occurredAt":"2026-09-01T00:02:00Z","location":"본사","wasCorrected":false,"originalDate":null,"originalTime":null,"originalOccurredAt":null,"reason":null}]}}`)},
			input:   `{"scope":"self","handWrittenOnly":true}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"time":"09:02"`)
			},
		},
		"attendance_current_get": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"attendance_current_get","result":{"memberID":"p1","email":"sample@example.com","companyID":"company-1","timeZone":"Asia/Seoul","serverTime":"2026-09-01T00:02:00Z","backdatedAfterMinutes":4320,"workLocations":[{"name":"Office","color":null}],"authorization":{"isAdmin":false,"teamViewVisibleToAll":true},"todayEvents":[],"latestEvent":null,"activeLeave":null}}`)},
			input:   `{}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"memberID":"p1"`)
			},
		},
		"attendance_team_page_get": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"attendance_team_page_get","result":{"companyID":"company-1","timeZone":"Asia/Seoul","serverTime":"2026-09-01T00:02:00Z","authorization":{"isAdmin":false,"teamViewVisibleToAll":true},"teamOffset":0,"teamLimit":12,"teamTotal":1,"teams":[{"teamKey":"team-1","name":"Sample Team","memberCount":1,"working":1,"done":0,"away":0,"needsCheckout":0,"notStarted":0,"recentClockIns":[],"recentClockOuts":[],"recordedLocations":[],"unknownLocationCount":0}],"selectedTeamKey":null,"memberOffset":0,"memberLimit":24,"memberTotal":0,"members":[]}}`)},
			input:   `{"pageKind":"teams","teamLimit":12}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"teamKey":"team-1"`)
			},
		},
		"attendance_changes_page_get": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"attendance_changes_page_get","result":{"scope":"person","personID":"p1","personName":"이샘플","from":"2026-08-02","to":"2026-09-01","serverTime":"2026-09-01T00:02:00Z","backdatedAfterMinutes":4320,"count":1,"totalCount":1,"pageOffset":0,"pageLimit":24,"attendance":[{"eventID":"a1","personID":"p1","person":"이샘플","kind":"clock_in","date":"2026-09-01","time":"09:02","occurredAt":"2026-09-01T00:02:00Z","location":"본사","wasCorrected":false,"originalDate":null,"originalTime":null,"originalOccurredAt":null,"reason":"근무지 정정","changedByID":"43300000-0000-4000-8000-000000000201","originalLocation":"외근","previousRecorded":true}]}}`)},
			input:   `{"scope":"all","handWrittenOnly":true,"pageOffset":0,"pageLimit":24,"selectedChangedByID":"43300000-0000-4000-8000-000000000201"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"changedByID":"43300000-0000-4000-8000-000000000201"`)
				expectResultHolds(t, answered, `"totalCount":1`)
			},
		},
		"attendance_team_dashboard_get": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"attendance_team_dashboard_get","result":{"companyID":"company-1","companyName":"Sample Company","companySummary":{"memberCount":1,"working":1,"done":0,"away":0,"notStarted":0,"needsCheckout":0},"timeZone":"Asia/Seoul","serverTime":"2026-09-01T00:02:00Z","authorization":{"isAdmin":false,"teamViewVisibleToAll":true},"teamOffset":0,"teamLimit":12,"teamTotal":1,"teams":[{"teamKey":"team-1","name":"Sample Team","memberCount":1,"working":1,"done":0,"away":0,"needsCheckout":0,"notStarted":0,"recentClockIns":[],"recentClockOuts":[],"recordedLocations":[],"unknownLocationCount":0}],"selectedTeamKey":null,"memberOffset":0,"memberLimit":24,"memberTotal":0,"members":[]}}`)},
			input:   `{"pageKind":"teams","teamLimit":12}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"companyName":"Sample Company"`)
				expectResultHolds(t, answered, `"working":1`)
			},
		},
		"attendance_add": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"attendance_add","result":{"status":"added","eventID":"a2","backdated":false,"event":{"id":"a2","personID":"p1","kind":"clock_in","occurredAt":"2026-09-01T00:02:00Z","location":"본사"}}}`)},
			input:   `{"kind":"clock_in","location":"본사"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"status":"added"`)
				expectResultHolds(t, answered, `"event":{"id":"a2","personID":"p1","kind":"clock_in","occurredAt":"2026-09-01T00:02:00Z","location":"본사"}`)
			},
		},
		"attendance_update": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"attendance_update","result":{"status":"corrected","eventID":"event-1","backdated":false}}`)},
			input:   `{"eventHint":"이샘플 · clock_in · 2026-09-01 09:02","time":"08:52","reason":"10분 일찍 왔습니다"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"status":"corrected"`)
			},
		},
		"company_settings_get": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"company_settings_get","result":{"name":"\uc5ec\uba85\uac70\ub9ac","country":"KR","locale":"ko","timeZone":"Asia/Seoul","currencyCode":"KRW","workLocations":[{"name":"\uc0ac\ubb34\uc2e4","color":null}],"leaveDays":15,"teamViewVisibleToAll":true,"profileImageURL":null}}`)},
			input:   `{}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"timeZone":"Asia/Seoul"`)
			},
		},
		"company_credits_get": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"company_credits_get","result":{"paidBy":"subscription","subscriptionStatus":"active","periodEndsAt":"2026-12-05T00:00:00Z","billedSeats":null,"creditsPerSeat":10000,"subscriptionCredits":24600,"permanentCredits":0,"usageLimit":10000,"myCreditsUsed":2300,"members":[]}}`)},
			input:   `{}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"myCreditsUsed":2300`)
			},
		},
		"company_invoice_list": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"company_invoice_list","result":{"invoices":[{"id":"in_1","issuedAt":"2026-12-05T00:00:00.000Z","description":"2 × InternKim seat","amount":40000,"currency":"krw","status":"paid","receiptURL":null}],"unbilledSeats":{"amount":0,"currency":null}}}`)},
			input:   `{}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"status":"paid"`)
			},
		},
		"company_top_up_get": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"company_top_up_get","result":{"setting":{"enabled":true,"thresholdCredits":3000,"amount":30000},"currency":"krw","offers":[{"amount":30000,"credits":18000}],"latestTopUp":null}}`)},
			input:   `{}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"thresholdCredits":3000`)
			},
		},
		"company_file_storage_get": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"company_file_storage_get","result":{"keptBytes":1200,"countedAt":"2026-12-05T00:00:00.000Z","capacityBytes":100000000000,"subscriptionEndedAt":"","keptUntil":""}}`)},
			input:   `{}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"keptBytes":1200`)
			},
		},
		"company_model_rule_list": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"company_model_rule_list","result":{"count":1,"rules":[{"ruleID":"rule-1","name":"프로젝트 코드","matcher":"regex","pattern":"PRJ-[0-9]{4}","description":null,"action":"mask","createdAt":"2026-12-07T00:00:00Z","updatedAt":"2026-12-07T00:00:00Z"}]}}`)},
			input:   `{}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"count":1`)
			},
		},
		"company_model_rule_add": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"company_model_rule_add","result":{"ruleID":"rule-1","name":"프로젝트 코드","matcher":"regex","pattern":"PRJ-[0-9]{4}","description":null,"action":"mask","createdAt":"2026-12-07T00:00:00Z","updatedAt":"2026-12-07T00:00:00Z"}}`)},
			input:   `{"name":"프로젝트 코드","matcher":"regex","pattern":"PRJ-[0-9]{4}"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"ruleID":"rule-1"`)
			},
		},
		"company_model_rule_update": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"company_model_rule_update","result":{"ruleID":"rule-1","name":"프로젝트 코드","matcher":"regex","pattern":"PRJ-[0-9]{4}","description":null,"action":"mask","createdAt":"2026-12-07T00:00:00Z","updatedAt":"2026-12-07T00:00:00Z"}}`)},
			input:   `{"ruleHint":"rule-1","pattern":"PRJ-[0-9]{4}"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"pattern":"PRJ-[0-9]{4}"`)
			},
		},
		"company_model_rule_delete": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"company_model_rule_delete","result":{"ruleID":"rule-1","name":"프로젝트 코드","matcher":"regex","pattern":"PRJ-[0-9]{4}","description":null,"action":"mask","createdAt":"2026-12-07T00:00:00Z","updatedAt":"2026-12-07T00:00:00Z"}}`)},
			input:   `{"ruleHint":"rule-1"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"ruleID":"rule-1"`)
			},
		},
		"plugin_set": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"plugin_set","result":{"pluginID":"plugin-1","name":"sample-calendar","version":"1.0.0","repository":"https://example.com/plugins.git","commit":"0123456789abcdef0123456789abcdef01234567","path":"plugins/sample-calendar","servers":[{"name":"samplecalendar","url":"https://calendar.example.com/mcp","scopes":["calendar.events"]}],"acceptedTools":[{"server":"samplecalendar","tool":"create_event","forcedApproval":false}],"skills":["schedule-a-meeting"],"installedBy":"member-1","installedAt":"2026-12-25T00:00:00Z"}}`)},
			input:   `{"name":"sample-calendar","version":"1.0.0","repository":"https://example.com/plugins.git","commit":"0123456789abcdef0123456789abcdef01234567","path":"plugins/sample-calendar","servers":[{"name":"samplecalendar","url":"https://calendar.example.com/mcp","scopes":["calendar.events"]}],"acceptedTools":[{"server":"samplecalendar","tool":"create_event","descriptorJSON":"{\"name\":\"samplecalendar__create_event\"}","originalInputSchemaJSON":"{\"type\":\"object\"}","forcedApproval":false}],"skills":["schedule-a-meeting"]}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"pluginID":"plugin-1"`)
			},
		},
		"plugin_list": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"plugin_list","result":{"count":1,"plugins":[{"pluginID":"plugin-1","name":"sample-calendar","version":"1.0.0","repository":"https://example.com/plugins.git","commit":"0123456789abcdef0123456789abcdef01234567","path":"plugins/sample-calendar","servers":[{"name":"samplecalendar","url":"https://calendar.example.com/mcp","scopes":["calendar.events"]}],"acceptedTools":[{"server":"samplecalendar","tool":"create_event","forcedApproval":false}],"skills":["schedule-a-meeting"],"installedBy":"member-1","installedAt":"2026-12-25T00:00:00Z"}]}}`)},
			input:   `{}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"count":1`)
			},
		},
		"plugin_server_get": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"plugin_server_get","result":{"plugin":"sample-calendar","server":{"name":"samplecalendar","url":"https://calendar.example.com/mcp","scopes":["calendar.events"]},"acceptedTools":[{"tool":"create_event","descriptorJSON":"{\"name\":\"samplecalendar__create_event\"}","forcedApproval":false}]}}`)},
			input:   `{"server":"samplecalendar"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"plugin":"sample-calendar"`)
			},
		},
		"plugin_delete": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"plugin_delete","result":{"pluginID":"plugin-1","name":"sample-calendar","version":"1.0.0","repository":"https://example.com/plugins.git","commit":"0123456789abcdef0123456789abcdef01234567","path":"plugins/sample-calendar","servers":[{"name":"samplecalendar","url":"https://calendar.example.com/mcp","scopes":["calendar.events"]}],"acceptedTools":[{"server":"samplecalendar","tool":"create_event","forcedApproval":false}],"skills":["schedule-a-meeting"],"installedBy":"member-1","installedAt":"2026-12-25T00:00:00Z"}}`)},
			input:   `{"pluginHint":"sample-calendar"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"pluginID":"plugin-1"`)
			},
		},
		"secret_sealing_key_get": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"secret_sealing_key_get","result":{"companyID":"company-1","memberID":"member-1","sealingKey":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"}}`)},
			input:   `{}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"sealingKey":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"`)
			},
		},
		"secret_add": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"secret_add","result":{"name":"github","purpose":"GitHub 로그인","bindingKind":"origin","bindingTarget":"https://github.com","plainFields":[{"label":"아이디","value":"sample"}],"secretFields":["비밀번호"],"keptAt":"2026-12-16T00:00:00.000Z"}}`)},
			input:   `{"name":"github","purpose":"GitHub 로그인","bindingKind":"origin","bindingTarget":"https://github.com","plainFields":[{"label":"아이디","value":"sample"}],"secretFields":[{"label":"비밀번호","sealed":{"version":1,"recipient":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA","enc":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA","ciphertext":"c2VhbGVk"}}]}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"secretFields":["비밀번호"]`)
			},
		},
		"secret_list": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"secret_list","result":{"count":1,"secrets":[{"name":"github","purpose":"GitHub 로그인","bindingKind":"origin","bindingTarget":"https://github.com","plainFields":[{"label":"아이디","value":"sample"}],"secretFields":["비밀번호"],"keptAt":"2026-12-16T00:00:00.000Z"}]}}`)},
			input:   `{}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"count":1`)
			},
		},
		"secret_delete": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"secret_delete","result":{"name":"github","purpose":"GitHub 로그인","bindingKind":"origin","bindingTarget":"https://github.com","plainFields":[{"label":"아이디","value":"sample"}],"secretFields":["비밀번호"],"keptAt":"2026-12-16T00:00:00.000Z"}}`)},
			input:   `{"secretHint":"github"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"name":"github"`)
			},
		},
		"company_settings_update": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"company_settings_update","result":{"name":"\uc5ec\uba85\uac70\ub9ac","country":"KR","locale":"ko","timeZone":"Asia/Tokyo","currencyCode":"KRW","workLocations":[],"leaveDays":15,"teamViewVisibleToAll":true,"profileImageURL":null}}`)},
			input:   `{"timeZone":"Asia/Tokyo"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"timeZone":"Asia/Tokyo"`)
			},
		},
		"company_info_get": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"company_info_get","result":{"language":"ko","name":"\uc8fc\uc2dd\ud68c\uc0ac \uc608\uc2dc","brandName":"","slogan":"","description":"","representative":"\uc774\uc0d8\ud50c","representativeTitle":"\ub300\ud45c\uc774\uc0ac","address":"\uc11c\uc6b8","officeAddress":"","jurisdiction":"","bankAccount":"","legalAttributes":[],"foundedDate":"","capital":null,"fiscalYearEnd":"","employeeCount":0,"phone":"","fax":"","email":"","website":"","missingFields":["bankAccount","phone","email"],"updatedAt":""}}`)},
			input:   `{"language":"ko"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"missingFields"`)
			},
		},
		"company_info_set": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"company_info_set","result":{"language":"ko","name":"\uc8fc\uc2dd\ud68c\uc0ac \uc608\uc2dc","brandName":"","slogan":"","description":"","representative":"\uc774\uc0d8\ud50c","representativeTitle":"\ub300\ud45c\uc774\uc0ac","address":"\uc11c\uc6b8","officeAddress":"","jurisdiction":"","bankAccount":"","legalAttributes":[{"label":"\uc0ac\uc5c5\uc790\ub4f1\ub85d\ubc88\ud638","value":"123-45-67890"}],"foundedDate":"","capital":null,"fiscalYearEnd":"","employeeCount":0,"phone":"","fax":"","email":"","website":"","missingFields":[],"updatedAt":"2026-09-03T00:00:00Z"}}`)},
			input:   `{"language":"ko","representative":"\uc774\uc0d8\ud50c","legalAttributes":"{\"\uc0ac\uc5c5\uc790\ub4f1\ub85d\ubc88\ud638\": \"123-45-67890\"}"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `123-45-67890`)
			},
		},
		"company_holiday_list": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"company_holiday_list","result":{"count":1,"year":2026,"holidays":[{"holidayID":"company-holiday-1","name":"\uac1c\ucc9c\uc808","date":"2026-10-03","recursAnnually":true,"createdAt":null,"updatedAt":null}]}}`)},
			input:   `{"year":2026}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"date":"2026-10-03"`)
			},
		},
		"company_holiday_add": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"company_holiday_add","result":{"holidayID":"company-holiday-2","name":"\ucc3d\ub9bd\uae30\ub150\uc77c","date":"2026-11-02","recursAnnually":false,"createdAt":"2026-09-03T00:00:00Z","updatedAt":"2026-09-03T00:00:00Z"}}`)},
			input:   `{"date":"2026-11-02","name":"\ucc3d\ub9bd\uae30\ub150\uc77c"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"holidayID":"company-holiday-2"`)
			},
		},
		"company_holiday_update": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"company_holiday_update","result":{"holidayID":"company-holiday-2","name":"\ucc3d\ub9bd\uae30\ub150\uc77c","date":"2026-11-03","recursAnnually":true,"createdAt":"2026-09-03T00:00:00Z","updatedAt":"2026-09-03T01:00:00Z"}}`)},
			input:   `{"holidayHint":"\ucc3d\ub9bd\uae30\ub150\uc77c","date":"2026-11-03","recursAnnually":true}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"recursAnnually":true`)
			},
		},
		"company_holiday_delete": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"company_holiday_delete","result":{"holidayID":"company-holiday-2","name":"\ucc3d\ub9bd\uae30\ub150\uc77c","date":"2026-11-03","recursAnnually":true,"createdAt":null,"updatedAt":null}}`)},
			input:   `{"holidayHint":"2026-11-03"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"holidayID":"company-holiday-2"`)
			},
		},
		"speech_settings_get": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"speech_settings_get","result":{"voice":"M2"}}`)},
			input:   `{}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"voice":"M2"`)
			},
		},
		"speech_settings_set": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"speech_settings_set","result":{"voice":"F1"}}`)},
			input:   `{"voice":"F1"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"voice":"F1"`)
			},
		},
		"notification_settings_get": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"notification_settings_get","result":{"categories":[{"category":"message","isOn":true,"isChoosable":true},{"category":"leave","isOn":true,"isChoosable":false},{"category":"mail","isOn":false,"isChoosable":true}],"mutedConversationIDs":["conversation-1"]}}`)},
			input:   `{}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"category":"leave","isOn":true,"isChoosable":false`)
			},
		},
		"notification_settings_set": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"notification_settings_set","result":{"categories":[{"category":"message","isOn":true,"isChoosable":true},{"category":"leave","isOn":true,"isChoosable":false},{"category":"mail","isOn":true,"isChoosable":true}],"mutedConversationIDs":["conversation-1"]}}`)},
			input:   `{"turnOn":["mail"]}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"category":"mail","isOn":true`)
			},
		},
		"conversation_mute": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"conversation_mute","result":{"conversationID":"conversation-1","isMuted":true,"mutedConversationIDs":["conversation-1"]}}`)},
			input:   `{"conversationID":"conversation-1"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"isMuted":true`)
			},
		},
		"conversation_report_add": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"conversation_report_add","result":{"reportID":"report-1"}}`)},
			input:   `{"reportedKind":"message","conversationID":"conversation-1","messageID":"message-1","reason":"abuse","comment":"sample comment"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"reportID":"report-1"`)
			},
		},
		"conversation_report_list": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"conversation_report_list","result":{"reports":[{"id":"report-1","reportedKind":"message","reason":"abuse","comment":null,"messageText":"sample message","conversationID":"conversation-1","messageID":"message-1","reportedAt":"2026-12-25T00:00:00Z","reporter":{"memberID":"member-1","name":"이샘플"},"reported":{"memberID":"member-2","name":"박예시"},"resolution":null,"resolvedAt":null,"resolvedBy":null}],"totalCount":1}}`)},
			input:   `{"status":"pending"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"totalCount":1`)
			},
		},
		"conversation_report_update": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"conversation_report_update","result":{"reportID":"report-1","resolution":"removed","resolvedAt":"2026-12-25T00:00:00Z"}}`)},
			input:   `{"reportID":"report-1","resolution":"removed"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"resolution":"removed"`)
			},
		},
		"conversation_block_add": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"conversation_block_add","result":{"blockedMemberID":"member-2"}}`)},
			input:   `{"memberID":"member-2"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"blockedMemberID":"member-2"`)
			},
		},
		"conversation_block_delete": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"conversation_block_delete","result":{"unblockedMemberID":"member-2"}}`)},
			input:   `{"memberID":"member-2"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"unblockedMemberID":"member-2"`)
			},
		},
		"conversation_block_list": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"conversation_block_list","result":{"blockedMembers":[{"memberID":"member-2","name":"박예시","blockedAt":"2026-12-25T00:00:00Z"}],"totalCount":1}}`)},
			input:   `{}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"totalCount":1`)
			},
		},
		"conversation_unmute": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"conversation_unmute","result":{"conversationID":"conversation-1","isMuted":false,"mutedConversationIDs":[]}}`)},
			input:   `{"conversationID":"conversation-1"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"isMuted":false`)
			},
		},
		"person_consent_get": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"person_consent_get","result":{"hasConsented":false,"consentedAt":""}}`)},
			input:   `{}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"hasConsented":false`)
			},
		},
		"person_consent_add": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"person_consent_add","result":{"hasConsented":true,"consentedAt":"2026-12-10T00:00:00.000Z"}}`)},
			input:   `{}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"hasConsented":true`)
			},
		},
		"notification_test_send": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"notification_test_send","result":{"reachedCount":1}}`)},
			input:   `{}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"reachedCount":1`)
			},
		},
		"person_token_list": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"person_token_list","result":{"tokens":[{"tokenName":"sample report","permission":"read","expiresAt":"2027-03-01T00:00:00Z","lastUsedAt":null,"madeThroughClientID":null,"isMakingThisCall":false}],"totalCount":1}}`)},
			input:   `{}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"tokenName":"sample report"`)
			},
		},
		"person_token_delete": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"person_token_delete","result":{"tokenName":"sample report"}}`)},
			input:   `{"tokenName":"sample report"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"tokenName":"sample report"`)
			},
		},
		"person_connected_app_list": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"person_connected_app_list","result":{"apps":[{"clientID":"client-1","name":"Sample app","grantedAt":"2026-12-01T00:00:00Z","permission":"read"}],"totalCount":1}}`)},
			input:   `{}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"clientID":"client-1"`)
			},
		},
		"person_connected_app_delete": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"person_connected_app_delete","result":{"clientID":"client-1","name":"Sample app"}}`)},
			input:   `{"appHint":"Sample app"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"clientID":"client-1"`)
			},
		},
		"person_account_delete": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"person_account_delete","result":{"personID":"person-1"}}`)},
			input:   `{}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"personID":"person-1"`)
			},
		},
		"channel_webhook_list": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"channel_webhook_list","result":{"count":1,"webhooks":[{"webhookID":"webhook-1","channelID":"channel-1","name":"배포 알림","holder":{"personID":"person-1","name":"이샘플"},"hasHolderLeft":false,"createdAt":"2027-01-02T00:00:00.000Z"}]}}`)},
			input:   `{"channelHint":"전사-공지"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"count":1`)
			},
		},
		"channel_webhook_delete": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"channel_webhook_delete","result":{"webhookID":"webhook-1","channelID":"channel-1","name":"배포 알림","holder":{"personID":"person-1","name":"이샘플"},"hasHolderLeft":false,"createdAt":"2027-01-02T00:00:00.000Z"}}`)},
			input:   `{"channelHint":"전사-공지","webhookHint":"배포 알림"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"webhookID":"webhook-1"`)
			},
		},
		"channel_order_get": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"channel_order_get","result":{"pinnedChannels":["channel-1"],"channelOrder":["channel-2","channel-1"]}}`)},
			input:   `{}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"pinnedChannels":["channel-1"]`)
			},
		},
		"channel_order_set": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"channel_order_set","result":{"pinnedChannels":[],"channelOrder":["channel-2","channel-1"]}}`)},
			input:   `{"channelOrder":["channel-2","channel-1"]}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"channelOrder":["channel-2","channel-1"]`)
			},
		},
		"channel_pin": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"channel_pin","result":{"channelID":"channel-1","isPinned":true,"pinnedChannels":["channel-1"],"channelOrder":[]}}`)},
			input:   `{"channelID":"channel-1"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"isPinned":true`)
			},
		},
		"channel_unpin": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"channel_unpin","result":{"channelID":"channel-1","isPinned":false,"pinnedChannels":[],"channelOrder":[]}}`)},
			input:   `{"channelID":"channel-1"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"isPinned":false`)
			},
		},
		"attendance_work_policy_get": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"attendance_work_policy_get","result":{"timeZone":"Asia/Seoul","workMode":"flexible","policy":{"version":1,"revisions":[{"effectiveDate":"1970-01-01","workMode":"flexible","workingWeekdays":[1,2,3,4,5],"dailyTargetMinutes":480,"weeklyTargetMinutes":2400,"referenceStartTime":"09:00","fixedStartTime":"","fixedEndTime":"","coreTimeEnabled":false,"coreStartTime":"","coreEndTime":"","breakPeriods":[],"nightStartTime":"22:00","nightEndTime":"06:00"}]},"people":[]}}`)},
			input:   `{}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"effectiveDate":"1970-01-01"`)
			},
		},
		"attendance_work_policy_set": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"attendance_work_policy_set","result":{"timeZone":"Asia/Seoul","effectiveDate":"2026-09-03","policy":{"version":1,"revisions":[{"effectiveDate":"2026-09-03","workMode":"fixed","workingWeekdays":[1,2,3,4],"dailyTargetMinutes":480,"weeklyTargetMinutes":1920,"referenceStartTime":"09:00","fixedStartTime":"09:00","fixedEndTime":"18:00","coreTimeEnabled":false,"coreStartTime":"","coreEndTime":"","breakPeriods":[{"startTime":"12:00","endTime":"13:00"}],"nightStartTime":"22:00","nightEndTime":"06:00"}]}}}`)},
			input:   `{"workMode":"fixed","workingWeekdays":[1,2,3,4],"dailyTargetMinutes":480,"weeklyTargetMinutes":1920,"referenceStartTime":"09:00","fixedStartTime":"09:00","fixedEndTime":"18:00","coreTimeEnabled":false,"coreStartTime":"","coreEndTime":"","breakPeriods":[{"startTime":"12:00","endTime":"13:00"}],"nightStartTime":"22:00","nightEndTime":"06:00"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"effectiveDate":"2026-09-03"`)
			},
		},
		"attendance_leave_policy_get": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"attendance_leave_policy_get","result":{"version":2,"balanceTrackingMode":"managed","fiscalYearStartMonth":1,"fiscalYearStartDay":1,"leaveTypes":[{"id":"annual","systemKind":"annual","name":"\uc5f0\ucc28","paid":true,"balanceMode":"annual","grantCadence":"annual","grantAmountMilliDays":15000,"expiryMode":"fiscalYearEnd","carryoverEnabled":false,"allowedUnits":["fullDay","halfDay","quarterDay"],"includeInSummary":true,"isActive":true,"isSystem":true,"sortOrder":0}],"updatedAt":""}}`)},
			input:   `{}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"balanceTrackingMode":"managed"`)
			},
		},
		"attendance_leave_policy_set": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"attendance_leave_policy_set","result":{"version":2,"balanceTrackingMode":"unlimited","fiscalYearStartMonth":3,"fiscalYearStartDay":1,"leaveTypes":[],"updatedAt":"2026-09-03T00:00:00Z"}}`)},
			input:   `{"balanceTrackingMode":"unlimited","fiscalYearStartMonth":3,"fiscalYearStartDay":1,"leaveTypes":[]}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"balanceTrackingMode":"unlimited"`)
			},
		},
		"company_metric_record": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"company_metric_record","result":{"metricID":"metric-1","metric":"annualRevenue","period":"2025","basis":"reported","amount":{"amount":1200000000,"currency":"KRW"},"value":null,"unit":null,"note":null,"updatedAt":"2026-09-04T00:00:00Z"}}`)},
			input:   `{"metric":"annualRevenue","period":"2025","basis":"reported","amount":{"amount":1200000000,"currency":"KRW"}}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"amount":{"amount":1200000000,"currency":"KRW"}`)
			},
		},
		"company_metric_list": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"company_metric_list","result":{"count":1,"metrics":[{"metricID":"metric-1","metric":"annualRevenue","period":"2025","basis":"reported","amount":{"amount":1200000000,"currency":"KRW"},"value":null,"unit":null,"note":null,"updatedAt":"2026-09-04T00:00:00Z"}]}}`)},
			input:   `{"metric":"annualRevenue","fromYear":2024}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"metric":"annualRevenue"`)
			},
		},
		"company_record_add": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"company_record_add","result":{"recordID":"record-1","category":"funding","date":"2025-12-01","title":"Seed round closed","detail":null,"amount":null,"attributes":[{"label":"round","value":"Seed"}],"updatedAt":"2026-09-04T00:00:00Z"}}`)},
			input:   `{"category":"funding","date":"2025-12-01","title":"Seed round closed","attributes":"{\"round\": \"Seed\"}"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"recordID":"record-1"`)
			},
		},
		"company_record_list": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"company_record_list","result":{"count":1,"records":[{"recordID":"record-1","category":"funding","date":"2025-12-01","title":"Seed round closed","detail":null,"amount":null,"attributes":[],"updatedAt":"2026-09-04T00:00:00Z"}]}}`)},
			input:   `{"category":"funding"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"category":"funding"`)
			},
		},
		"company_record_update": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"company_record_update","result":{"recordID":"record-1","category":"funding","date":"2025-12-01","title":"Pre-seed round closed","detail":null,"amount":null,"attributes":[],"updatedAt":"2026-09-04T01:00:00Z"}}`)},
			input:   `{"recordHint":"Seed round closed","title":"Pre-seed round closed"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"title":"Pre-seed round closed"`)
			},
		},
		"company_record_delete": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"company_record_delete","result":{"recordID":"record-1","category":"funding","date":"2025-12-01","title":"Pre-seed round closed","detail":null,"amount":null,"attributes":[],"updatedAt":"2026-09-04T01:00:00Z"}}`)},
			input:   `{"recordHint":"record-1"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"recordID":"record-1"`)
			},
		},
		"company_equity_add": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"company_equity_add","result":{"entryID":"entry-1","effectiveDate":"2026-06-30","holder":"Sample Kim","holderKind":"founder","securityClass":"common","shares":600000,"fundingRecordID":null,"note":null}}`)},
			input:   `{"effectiveDate":"2026-06-30","holder":"Sample Kim","holderKind":"founder","shares":600000}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"entryID":"entry-1"`)
			},
		},
		"company_equity_list": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"company_equity_list","result":{"asOfDate":"2026-06-30","totalShares":600000,"holdings":[{"holder":"Sample Kim","holderKind":"founder","securityClass":"common","shares":600000,"percent":100}],"entries":[{"entryID":"entry-1","effectiveDate":"2026-06-30","holder":"Sample Kim","holderKind":"founder","securityClass":"common","shares":600000,"fundingRecordID":null,"note":null}]}}`)},
			input:   `{"asOfDate":"2026-06-30"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"totalShares":600000`)
			},
		},
		"company_equity_delete": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"company_equity_delete","result":{"entryID":"entry-1","effectiveDate":"2026-06-30","holder":"Sample Kim","holderKind":"founder","securityClass":"common","shares":600000,"fundingRecordID":null,"note":null}}`)},
			input:   `{"entryHint":"entry-1"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"entryID":"entry-1"`)
			},
		},
		"company_document_register": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"company_document_register","result":{"documentID":"document-1","documentNumber":"Q-2026-001","kind":"issued","documentType":"quote","title":"ABC Trading onboarding quote","counterpart":"ABC Trading","language":"ko","filePath":null,"summary":"A quote for the onboarding consulting.","requesterID":"member-1","createdAt":"2026-09-04T00:00:00Z","updatedAt":"2026-09-04T00:00:00Z","date":null,"period":null,"status":null,"supersedes":null,"sha256":null,"tags":[],"storagePath":null,"sizeBytes":null,"published":null}}`)},
			input:   `{"documentType":"quote","title":"ABC Trading onboarding quote","counterpart":"ABC Trading","language":"ko","summary":"A quote for the onboarding consulting."}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"documentNumber":"Q-2026-001"`)
			},
		},
		"company_document_list": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"company_document_list","result":{"count":1,"documents":[{"documentID":"document-1","documentNumber":"Q-2026-001","kind":"issued","documentType":"quote","title":"ABC Trading onboarding quote","counterpart":"ABC Trading","language":"ko","filePath":null,"summary":"A quote for the onboarding consulting.","requesterID":"member-1","createdAt":"2026-09-04T00:00:00Z","updatedAt":"2026-09-04T00:00:00Z","date":null,"period":null,"status":null,"supersedes":null,"sha256":null,"tags":[],"storagePath":null,"sizeBytes":null,"published":null}]}}`)},
			input:   `{"type":"quote"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"documentType":"quote"`)
			},
		},
		"company_document_search": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"company_document_search","result":{"count":1,"documents":[{"documentID":"document-1","documentNumber":"Q-2026-001","kind":"issued","documentType":"quote","title":"ABC Trading onboarding quote","counterpart":"ABC Trading","language":"ko","filePath":null,"summary":"A quote for the onboarding consulting.","requesterID":"member-1","createdAt":"2026-09-04T00:00:00Z","updatedAt":"2026-09-04T00:00:00Z","date":null,"period":null,"status":null,"supersedes":null,"sha256":null,"tags":[],"storagePath":null,"sizeBytes":null,"published":null}]}}`)},
			input:   `{"query":"what did we quote ABC Trading","limit":3}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"documentID":"document-1"`)
			},
		},
		"company_document_recall": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"company_document_recall","result":{"facts":[{"id":"document-1","content":"Data room document \"ABC Trading onboarding quote\" with ABC Trading: A quote for the onboarding consulting.","validAt":"2026-09-04"}]}}`)},
			input:   `{"query":"what did we quote ABC Trading","limit":3}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"id":"document-1"`)
			},
		},
		"company_document_update": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"company_document_update","result":{"documentID":"document-1","documentNumber":"Q-2026-001","kind":"issued","documentType":"quote","title":"ABC Trading onboarding quote","counterpart":"ABC Trading","language":"ko","filePath":"shared/documents/quote/abc.md","summary":"A quote for the onboarding consulting.","requesterID":"member-1","createdAt":"2026-09-04T00:00:00Z","updatedAt":"2026-09-04T00:00:00Z","date":null,"period":null,"status":null,"supersedes":null,"sha256":null,"tags":[],"storagePath":null,"sizeBytes":null,"published":null}}`)},
			input:   `{"documentHint":"Q-2026-001","filePath":"shared/documents/quote/abc.md"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"filePath":"shared/documents/quote/abc.md"`)
			},
		},
		"company_document_upload": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"company_document_upload","result":{"storagePath":"company-1/dataroom/Q/QQ/abc-quote.document-1.pdf","uploadURL":"https://example.test/storage/v1/object/upload/sign/asset/company-1/dataroom/Q/QQ/abc-quote.document-1.pdf?token=signed"}}`)},
			input:   `{"documentHint":"Q-2026-001","originalFileName":"abc quote.pdf"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"storagePath":"company-1/dataroom/Q/QQ/`)
			},
		},
		"file_upload": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"file_upload","result":{"uploads":[{"fileName":"report.pdf","uploadURL":"https://example.test/storage/v1/object/upload/sign/asset/company-1/person/member-1/upload/file-1?token=signed","headers":[{"name":"x-metadata","value":"e30="}],"attachment":"company-1/person/member-1/upload/file-1"}]}}`)},
			input:   `{"fileNames":["report.pdf"]}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"attachment":"company-1/person/member-1/upload/file-1"`)
			},
		},
		"file_list": {
			kind: provesBehaviour,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answeringPerCall(func(request *http.Request) (int, string) {
				if request.URL.Path == "/files/api/roots" {
					return http.StatusOK, `{"roots":[{"id":"personal","label":"개인","agentPath":"/workspace/private/people/member-1","kind":"personal"}]}`
				}
				return http.StatusOK, `{"path":"/workspace/private/people/member-1","entries":[{"name":"보고서.pdf","agentPath":"/workspace/private/people/member-1/보고서.pdf","isDirectory":false,"size":12,"modifiedAt":"2026-12-31T00:00:00Z"}]}`
			})},
			input: `{}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"folderPath":"/workspace/private/people/member-1"`)
				expectResultHolds(t, answered, `"path":"/workspace/private/people/member-1/보고서.pdf"`)
			},
		},
		"file_download": {
			kind:    provesBehaviour,
			reaches: map[gateBackend]*standingIn{relayOverHTTP: answering(`{"transfer":{"state":"ready","address":"https://example.test/storage/v1/object/sign/asset/company-1/file/copy-1?token=signed","sizeBytes":12}}`)},
			input:   `{"path":"/workspace/private/people/member-1/보고서.pdf"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"fileName":"보고서.pdf","isReady":true,"downloadURL":"https://example.test/`)
			},
		},
		"file_add": {
			kind:    provesBehaviour,
			reaches: map[gateBackend]*standingIn{relayOverHTTP: answering(`{"transfer":{"state":"ready","file":{"path":"/workspace/private/people/member-1/보고서 (2).pdf","sizeBytes":12}}}`)},
			input:   `{"attachments":["company-1/person/member-1/upload/file-1"],"folderPath":"/workspace/private/people/member-1"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"isAdded":true,"path":"/workspace/private/people/member-1/보고서 (2).pdf"`)
			},
		},
		"mail_attachment_download": {
			kind: provesBehaviour,
			reaches: map[gateBackend]*standingIn{
				admindOverHTTP: answering(`{"uid":42,"mailbox":"INBOX","attachments":[{"partID":"2","filename":"견적서.pdf"}]}`),
				relayOverHTTP:  answering(`{"transfer":{"state":"ready","address":"https://example.test/storage/v1/object/sign/asset/company-1/file/copy-2?token=signed","sizeBytes":26214400}}`),
			},
			input: `{"mailbox":"INBOX","messageUID":"42","partID":"2"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"fileName":"견적서.pdf","isReady":true`)
				expectResultHolds(t, answered, `"sizeBytes":26214400`)
			},
		},
		"mail_connection_update": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"mail_connection_update","result":{"email":"sample@example.com","fromAddress":"sample@example.com","displayName":"이샘플","imapHost":"imap.example.com","imapPort":993,"imapSecurity":"tls","imapUsername":"sample@example.com","smtpHost":"smtp.example.com","smtpPort":587,"smtpSecurity":"starttls","smtpUsername":"sample@example.com","defaultMailbox":"INBOX","sentMailbox":"Sent","isConfigured":true,"hasIMAPPassword":true,"hasSMTPPassword":true}}`)},
			input:   `{"displayName":"이샘플"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"displayName":"이샘플"`)
			},
		},
		"person_picture_set": {
			kind: provesCarrying,
			reaches: map[gateBackend]*standingIn{
				admindOverTheSocket: answering(`{"tool":"person_picture_set","result":{"personID":"member-1"}}`),
				relayOverHTTP:       answering(`{"file":{"path":"company-1/person/member-1/upload/file-1","filename":"face.png","contentType":"image/png","sizeBytes":12,"address":"https://example.test/storage/v1/object/sign/asset/company-1/person/member-1/upload/file-1?token=signed"}}`),
			},
			input: `{"attachments":["company-1/person/member-1/upload/file-1"]}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"personID":"member-1"`)
			},
		},
		"company_image_upload": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"company_image_upload","result":{"storagePath":"company-1/dataroom/C/CR/seal.2026-10-04.document-1.png","uploadURL":"https://example.test/storage/v1/object/upload/sign/asset/company-1/dataroom/C/CR/seal.2026-10-04.document-1.png?token=signed"}}`)},
			input:   `{"image":"seal","fileName":"seal.png"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"storagePath":"company-1/dataroom/C/CR/seal.2026-10-04.document-1.png"`)
			},
		},
		"company_document_download": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"company_document_download","result":{"storagePath":"company-1/dataroom/Q/QQ/abc-quote.document-1.pdf","downloadURL":"https://example.test/storage/v1/object/sign/asset/company-1/dataroom/Q/QQ/abc-quote.document-1.pdf?token=signed"}}`)},
			input:   `{"documentHint":"Q-2026-001"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"downloadURL":"https://example.test/`)
			},
		},
		"attendance_delete": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"attendance_delete","result":{"status":"asked","eventID":null,"backdated":true}}`)},
			input:   `{"eventHint":"이샘플 · clock_in · 2026-08-04 09:02","reason":"두 번 찍혔습니다"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"status":"asked"`)
			},
		},
		"crm_activity_list": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"crm_activity_list","result":{"count":1,"activities":[{"activityID":"t1","organizationID":"o1","opportunityID":"p1","contactID":"c1","business":"\uc601\uc5c5","kind":"meeting","title":"\ud0a5\uc624\ud504 \ubbf8\ud305","occurredAt":"2026-09-02T00:00:00Z","content":"\uc694\uad6c\uc0ac\ud56d\uc744 \ub4e4\uc5c8\ub2e4","taskStatus":"completed","ownerPersonID":"m1","requesterPersonID":"m1","isEvent":false,"isWholeDay":false,"startsAt":"","endsAt":"","notifyMinutesBefore":null,"location":"","createdAt":"2026-09-02T00:00:00Z","updatedAt":"2026-09-03T00:00:00Z"}],"registeredLabels":{"businesses":[{"name":"\uc601\uc5c5","color":"#2563eb"}],"types":[{"name":"meeting"}],"sizes":["XS","S","M","L","XL","XXL"],"statuses":["planned","in_progress","completed","requested","paused","rejected","stopped"]}}}`)},
			input:   `{"opportunityHint":"ABC\uc0c1\uc0ac \ub3c4\uc785"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"color":"#2563eb"`)
			},
		},
		"crm_activity_save": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"crm_activity_save","result":{"activityID":"t1","organizationID":"o1","opportunityID":"p1","contactID":"c1","business":"\uc601\uc5c5","kind":"meeting","title":"\ud0a5\uc624\ud504 \ubbf8\ud305","occurredAt":"2026-09-02T00:00:00Z","content":"\uc694\uad6c\uc0ac\ud56d\uc744 \ub4e4\uc5c8\ub2e4","taskStatus":"completed","ownerPersonID":"m1","requesterPersonID":"m1","isEvent":false,"isWholeDay":false,"startsAt":"","endsAt":"","notifyMinutesBefore":null,"location":"","createdAt":"2026-09-02T00:00:00Z","updatedAt":"2026-09-03T00:00:00Z"}}`)},
			input:   `{"organizationHint":"ABC\uc0c1\uc0ac","title":"\ud0a5\uc624\ud504 \ubbf8\ud305","kind":"meeting","note":"\uc694\uad6c\uc0ac\ud56d\uc744 \ub4e4\uc5c8\ub2e4","occurredAt":"2026-09-02T00:00:00Z"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"activityID":"t1"`)
			},
		},
		"crm_organization_list": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"crm_organization_list","result":{"count":1,"organizations":[{"organizationID":"o1","name":"ABC\uc0c1\uc0ac","status":"active","types":["customer"],"tags":["\uc11c\uc6b8"],"importance":"high","ownerPersonID":"m1","address":"\uc11c\uc6b8","description":"","audit":{"createdAt":"2026-09-01T00:00:00Z","createdByPersonID":"m1","updatedAt":"2026-09-04T00:00:00Z","updatedByPersonID":"m1","archivedAt":null,"archivedByPersonID":""}}]}}`)},
			input:   `{"query":"ABC"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"organizationID":"o1"`)
			},
		},
		"crm_organization_add": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"crm_organization_add","result":{"organizationID":"o1","name":"ABC\uc0c1\uc0ac","status":"active","types":["customer"],"tags":["\uc11c\uc6b8"],"importance":"high","ownerPersonID":"m1","address":"\uc11c\uc6b8","description":"","audit":{"createdAt":"2026-09-01T00:00:00Z","createdByPersonID":"m1","updatedAt":"2026-09-04T00:00:00Z","updatedByPersonID":"m1","archivedAt":null,"archivedByPersonID":""}}}`)},
			input:   `{"name":"ABC\uc0c1\uc0ac","types":["customer"],"importance":"high"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"name":"ABC\uc0c1\uc0ac"`)
			},
		},
		"crm_organization_update": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"crm_organization_update","result":{"organizationID":"o1","name":"ABC\uc0c1\uc0ac","status":"active","types":["customer"],"tags":["\uc11c\uc6b8"],"importance":"high","ownerPersonID":"m1","address":"\uc11c\uc6b8","description":"","audit":{"createdAt":"2026-09-01T00:00:00Z","createdByPersonID":"m1","updatedAt":"2026-09-04T00:00:00Z","updatedByPersonID":"m1","archivedAt":null,"archivedByPersonID":""}}}`)},
			input:   `{"organizationHint":"ABC\uc0c1\uc0ac","importance":"high"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"importance":"high"`)
			},
		},
		"crm_organization_archive": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"crm_organization_archive","result":{"recordID":"o1","name":"ABC\uc0c1\uc0ac","archivedAt":"2026-09-04T00:00:00Z"}}`)},
			input:   `{"organizationHint":"ABC\uc0c1\uc0ac"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"recordID":"o1"`)
			},
		},
		"crm_contact_list": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"crm_contact_list","result":{"count":1,"contacts":[{"contactID":"c1","organizationID":"o1","name":"\uc774\uc0d8\ud50c","email":"sample@example.com","phoneNumber":"","role":"\uad6c\ub9e4\ud300\uc7a5","department":"","description":"","audit":{"createdAt":"2026-09-01T00:00:00Z","createdByPersonID":"m1","updatedAt":"2026-09-04T00:00:00Z","updatedByPersonID":"m1","archivedAt":null,"archivedByPersonID":""}}]}}`)},
			input:   `{"organizationHint":"ABC\uc0c1\uc0ac"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"contactID":"c1"`)
			},
		},
		"crm_contact_add": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"crm_contact_add","result":{"contactID":"c1","organizationID":"o1","name":"\uc774\uc0d8\ud50c","email":"sample@example.com","phoneNumber":"","role":"\uad6c\ub9e4\ud300\uc7a5","department":"","description":"","audit":{"createdAt":"2026-09-01T00:00:00Z","createdByPersonID":"m1","updatedAt":"2026-09-04T00:00:00Z","updatedByPersonID":"m1","archivedAt":null,"archivedByPersonID":""}}}`)},
			input:   `{"organizationHint":"ABC\uc0c1\uc0ac","name":"\uc774\uc0d8\ud50c","email":"sample@example.com"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"email":"sample@example.com"`)
			},
		},
		"crm_contact_update": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"crm_contact_update","result":{"contactID":"c1","organizationID":"o1","name":"\uc774\uc0d8\ud50c","email":"sample@example.com","phoneNumber":"","role":"\uad6c\ub9e4\ud300\uc7a5","department":"","description":"","audit":{"createdAt":"2026-09-01T00:00:00Z","createdByPersonID":"m1","updatedAt":"2026-09-04T00:00:00Z","updatedByPersonID":"m1","archivedAt":null,"archivedByPersonID":""}}}`)},
			input:   `{"contactHint":"sample@example.com","role":"\uad6c\ub9e4\ud300\uc7a5"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"role":"\uad6c\ub9e4\ud300\uc7a5"`)
			},
		},
		"crm_contact_archive": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"crm_contact_archive","result":{"recordID":"c1","name":"\uc774\uc0d8\ud50c","archivedAt":"2026-09-04T00:00:00Z"}}`)},
			input:   `{"contactHint":"sample@example.com"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"recordID":"c1"`)
			},
		},
		"crm_opportunity_list": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"crm_opportunity_list","result":{"count":1,"opportunities":[{"opportunityID":"p1","organizationID":"o1","contactID":"c1","title":"ABC\uc0c1\uc0ac \ub3c4\uc785","business":"\uc601\uc5c5","pipeline":"partnership","stage":"review","stagePosition":0,"stageChangedAt":"2026-09-04T00:00:00Z","ownerPersonID":"m1","amount":{"amount":18000000,"currency":"KRW"},"settledAmount":null,"importance":"high","expectedCloseAt":"2026-09-30T14:59:59.999Z","expectedCloseTimeZone":"Asia/Seoul","lostReason":"","description":"","activityCount":2,"audit":{"createdAt":"2026-09-01T00:00:00Z","createdByPersonID":"m1","updatedAt":"2026-09-04T00:00:00Z","updatedByPersonID":"m1","archivedAt":null,"archivedByPersonID":""}}]}}`)},
			input:   `{"organizationHint":"ABC\uc0c1\uc0ac","stage":"review"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"stage":"review"`)
			},
		},
		"crm_opportunity_add": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"crm_opportunity_add","result":{"opportunityID":"p1","organizationID":"o1","contactID":"c1","title":"ABC\uc0c1\uc0ac \ub3c4\uc785","business":"\uc601\uc5c5","pipeline":"partnership","stage":"waiting","stagePosition":0,"stageChangedAt":"2026-09-04T00:00:00Z","ownerPersonID":"m1","amount":{"amount":18000000,"currency":"KRW"},"settledAmount":null,"importance":"high","expectedCloseAt":"2026-09-30T14:59:59.999Z","expectedCloseTimeZone":"Asia/Seoul","lostReason":"","description":"","activityCount":2,"audit":{"createdAt":"2026-09-01T00:00:00Z","createdByPersonID":"m1","updatedAt":"2026-09-04T00:00:00Z","updatedByPersonID":"m1","archivedAt":null,"archivedByPersonID":""}}}`)},
			input:   `{"organizationHint":"ABC\uc0c1\uc0ac","title":"ABC\uc0c1\uc0ac \ub3c4\uc785","amount":{"amount":18000000,"currency":"KRW"}}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"stage":"waiting"`)
			},
		},
		"crm_opportunity_update": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"crm_opportunity_update","result":{"opportunityID":"p1","organizationID":"o1","contactID":"c1","title":"ABC\uc0c1\uc0ac \ub3c4\uc785","business":"\uc601\uc5c5","pipeline":"partnership","stage":"review","stagePosition":0,"stageChangedAt":"2026-09-04T00:00:00Z","ownerPersonID":"m1","amount":{"amount":18000000,"currency":"KRW"},"settledAmount":null,"importance":"high","expectedCloseAt":"2026-09-30T14:59:59.999Z","expectedCloseTimeZone":"Asia/Seoul","lostReason":"","description":"","activityCount":2,"audit":{"createdAt":"2026-09-01T00:00:00Z","createdByPersonID":"m1","updatedAt":"2026-09-04T00:00:00Z","updatedByPersonID":"m1","archivedAt":null,"archivedByPersonID":""}}}`)},
			input:   `{"opportunityHint":"ABC\uc0c1\uc0ac \ub3c4\uc785","amount":{"amount":18000000,"currency":"KRW"}}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"amount":{"amount":18000000,"currency":"KRW"}`)
			},
		},
		"crm_opportunity_move": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"crm_opportunity_move","result":{"opportunityID":"p1","organizationID":"o1","contactID":"c1","title":"ABC\uc0c1\uc0ac \ub3c4\uc785","business":"\uc601\uc5c5","pipeline":"partnership","stage":"done","stagePosition":1,"stageChangedAt":"2026-09-04T00:00:00Z","ownerPersonID":"m1","amount":{"amount":18000000,"currency":"KRW"},"settledAmount":{"amount":18000000,"currency":"KRW"},"importance":"high","expectedCloseAt":"2026-09-30T14:59:59.999Z","expectedCloseTimeZone":"Asia/Seoul","lostReason":"","description":"","activityCount":2,"audit":{"createdAt":"2026-09-01T00:00:00Z","createdByPersonID":"m1","updatedAt":"2026-09-04T00:00:00Z","updatedByPersonID":"m1","archivedAt":null,"archivedByPersonID":""}}}`)},
			input:   `{"opportunityHint":"ABC\uc0c1\uc0ac \ub3c4\uc785","stage":"done","position":1}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"settledAmount":{"amount":18000000,"currency":"KRW"}`)
			},
		},
		"crm_opportunity_archive": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"crm_opportunity_archive","result":{"recordID":"p1","name":"ABC\uc0c1\uc0ac \ub3c4\uc785","archivedAt":"2026-09-04T00:00:00Z"}}`)},
			input:   `{"opportunityHint":"ABC\uc0c1\uc0ac \ub3c4\uc785"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"recordID":"p1"`)
			},
		},
		"crm_vocabulary_get": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"crm_vocabulary_get","result":{"organizationTypes":[{"id":"customer","name":"\uace0\uac1d"}],"pipelines":[{"id":"partnership","name":"\ud30c\ud2b8\ub108\uc2ed"}],"stages":[{"stage":"waiting","outcome":"open"},{"stage":"in_progress","outcome":"open"},{"stage":"review","outcome":"open"},{"stage":"done","outcome":"won"},{"stage":"on_hold","outcome":"on_hold"},{"stage":"lost","outcome":"lost"}]}}`)},
			input:   `{}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"stage":"on_hold"`)
			},
		},
		"crm_record_import": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"crm_record_import","result":{"dryRun":true,"written":false,"created":1,"updated":0,"skipped":0,"refused":0,"rows":[{"line":2,"outcome":"create","duplicateOfID":"","recordID":"","problems":[]}]}}`)},
			input:   `{"kind":"organization","dryRun":true,"rows":[{"line":2,"name":"\uc0d8\ud50c\uc0c1\uc0ac"}]}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"outcome":"create"`)
			},
		},
		"crm_vocabulary_set": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"crm_vocabulary_set","result":{"organizationTypes":[{"id":"customer","name":"\uace0\uac1d"}],"pipelines":[{"id":"partnership","name":"\ud30c\ud2b8\ub108\uc2ed"}],"stages":[{"stage":"waiting","outcome":"open"},{"stage":"in_progress","outcome":"open"},{"stage":"review","outcome":"open"},{"stage":"done","outcome":"won"},{"stage":"on_hold","outcome":"on_hold"},{"stage":"lost","outcome":"lost"}]}}`)},
			input:   `{"organizationTypes":[{"id":"customer","name":"\uace0\uac1d"}],"pipelines":[{"id":"partnership","name":"\ud30c\ud2b8\ub108\uc2ed"}]}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"id":"partnership"`)
			},
		},
		"task_vocabulary_set": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"task_vocabulary_set","result":{"businesses":[{"name":"\uc0ac\uc5c5\ud558\ub098","color":"#2563eb"}],"types":[{"name":"\uac1c\uc120"}],"sizes":["XS","S","M","L","XL","XXL"],"statuses":["planned","in_progress","completed","requested","paused","rejected","stopped"],"etcBusinessColor":"#94a3b8"}}`)},
			input:   `{"businesses":[{"name":"\uc0ac\uc5c5\ud558\ub098","color":"#2563eb"}],"types":[{"name":"\uac1c\uc120"}],"etcBusinessColor":"#94a3b8"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"etcBusinessColor":"#94a3b8"`)
			},
		},
		"host_version_get": {
			kind: provesBehaviour,
			reaches: map[gateBackend]*standingIn{
				admindOverTheSocket: answering(`{"installedVersion":"v2026.10.01.000000","channel":"stable","updateMethod":"apt","latestStable":{"version":"v2026.10.02.090000","publishedAt":"2026-10-02T09:00:00Z","notes":"Faster replies."},"isUpdateAvailable":true}`),
			},
			input: `{}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"isUpdateAvailable":true`)
			},
		},
		"host_diagnostics_get": {
			kind: provesBehaviour,
			reaches: map[gateBackend]*standingIn{
				admindOverTheSocket: answering(`{"taskEvents":[{"name":"tool.failed","body":"process exited"}]}`),
			},
			input: `{"view":"run","taskRunID":"sample-run"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"document":"{\"taskEvents\"`)
			},
		},
		"persona_identity_get": {
			kind: provesBehaviour,
			reaches: map[gateBackend]*standingIn{
				admindOverTheSocket: answering(`{"schemaVersion":1,"names":["김인턴","Intern Kim"],"handle":"internkim"}`),
			},
			input: `{}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"handle":"internkim"`)
			},
		},
		"persona_identity_update": {
			kind: provesBehaviour,
			reaches: map[gateBackend]*standingIn{
				admindOverTheSocket: echoingWritesOver(`{"schemaVersion":1,"names":["김인턴"],"handle":"internkim"}`),
			},
			input: `{"names":["이샘플"]}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"handle":"internkim"`)
				expectResultHolds(t, answered, `"names":["이샘플"]`)
			},
		},
		"persona_profile_get": {
			kind: provesBehaviour,
			reaches: map[gateBackend]*standingIn{
				admindOverTheSocket: answering(`{"schemaVersion":1,"callMe":"샘플 님","morningBriefing":{"enabled":true,"time":"08:00"}}`),
			},
			input: `{}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"enabled":true`)
			},
		},
		"persona_profile_update": {
			kind: provesBehaviour,
			reaches: map[gateBackend]*standingIn{
				admindOverTheSocket: echoingWritesOver(`{"schemaVersion":1,"callMe":"샘플 님","morningBriefing":{"enabled":true,"time":"08:00"}}`),
			},
			input: `{"morningBriefing":{"enabled":false}}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"morningBriefing":{"enabled":false,"time":"08:00"}`)
			},
		},
		"persona_principles_get": {
			kind: provesBehaviour,
			reaches: map[gateBackend]*standingIn{
				admindOverTheSocket: answering(`{"history":[{"version":1,"document":{"schemaVersion":1},"reason":"defaults","createdAt":"2026-11-01T00:00:00Z","origin":"defaults"}]}`),
			},
			input: `{}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"origin":"defaults"`)
			},
		},
		"persona_principles_update": {
			kind: provesBehaviour,
			reaches: map[gateBackend]*standingIn{
				admindOverTheSocket: principlesAnswering(`{"version":3,"document":{"schemaVersion":1,"values":["성실하게 일한다"]},"reason":"","createdAt":"2026-11-01T00:00:00Z","origin":"administrator"}`),
			},
			input: `{"boundaries":["비밀번호를 묻지 않는다"],"reason":"sample"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"version":3`)
			},
		},
		"persona_principles_revert": {
			kind: provesBehaviour,
			reaches: map[gateBackend]*standingIn{
				admindOverTheSocket: principlesAnswering(earlierAndLaterPrinciples),
			},
			input: `{"version":1}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"version":3`)
			},
		},
		"persona_learning_get": {
			kind: provesBehaviour,
			reaches: map[gateBackend]*standingIn{
				admindOverTheSocket: answering(`{"skills":[],"settings":{"enabled":true,"activeLimit":12},"activeCount":0}`),
			},
			input: `{}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"activeLimit":12`)
			},
		},
		"persona_learning_update": {
			kind: provesBehaviour,
			reaches: map[gateBackend]*standingIn{
				admindOverTheSocket: echoingWritesOver(`{"enabled":true,"activeLimit":12}`),
			},
			input: `{"enabled":false}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"enabled":false`)
				expectResultHolds(t, answered, `"activeLimit":12`)
			},
		},
		"persona_learned_skill_update": {
			kind: provesBehaviour,
			reaches: map[gateBackend]*standingIn{
				admindOverTheSocket: answering(`{"id":"sample-skill","action":"retire","ok":true}`),
			},
			input: `{"id":"sample-skill","retired":true}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"action":"retire"`)
			},
		},
		"host_update": {
			kind: provesBehaviour,
			reaches: map[gateBackend]*standingIn{
				admindOverTheSocket: answering(`{"status":"started","fromVersion":"v2026.10.01.000000","toVersion":"v2026.10.02.090000","startedAt":"2026-10-02T14:00:00Z","expectedDowntimeSeconds":60}`),
			},
			input: `{"targetVersion":"v2026.10.02.090000"}`,
			arrives: func(arriving capabilities.ToolInvokeRequest) capabilities.ToolInvokeRequest {
				arriving.Context.HoldID = "held-test"
				return arriving
			},
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"status":"started"`)
			},
		},
		"task_label_get": {
			kind: provesBehaviour,
			reaches: map[gateBackend]*standingIn{
				admindOverTheSocket: answering(`{"business":"\uc601\uc5c5","type":"","size":"M"}`),
			},
			input: `{"title":"\uc81c\uc548\uc11c"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"size":"M"`)
			},
		},
		"task_draft_get": {
			kind: provesBehaviour,
			reaches: map[gateBackend]*standingIn{
				admindOverTheSocket: answering(`{"tasks":[{"title":"견적서"}]}`),
			},
			input: `{"note":"견적서 보내기"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"title":"견적서"`)
			},
		},
		"person_update": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"person_update","result":{"personID":"person-1","name":"\uc774\uc0d8\ud50c","email":"member@example.com","handle":"sample","mention":"@\uc774\uc0d8\ud50c","jobTitle":"\ud3b8\uc9d1\uc7a5","teamID":"team-1","teamName":"\ud3b8\uc9d1\ud300","supervisorID":"","supervisorName":"","phoneNumber":"","hireDate":"2026-03-02","isAdmin":false,"employmentStatus":"active"}}`)},
			input:   `{"personHint":"member@example.com","jobTitle":"\ud3b8\uc9d1\uc7a5"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"personID":"person-1"`)
			},
		},
		"person_administrator_update": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"person_administrator_update","result":{"personID":"person-1","name":"이샘플","email":"member@example.com","isAdmin":true,"employmentStatus":"active"}}`)},
			input:   `{"personHint":"member@example.com","isAdmin":true}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"isAdmin":true`)
			},
		},
		"person_time_zone_update": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"person_time_zone_update","result":{"personID":"person-1","timeZone":"America/New_York"}}`)},
			input:   `{"timeZone":"America/New_York"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"timeZone":"America/New_York"`)
			},
		},
		"task_invite": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"task_invite","result":{"invitationID":"71000000-0000-4000-8000-000000000001","sent":true}}`)},
			input:   `{"email":"partner@example.com","businesses":["\uc0ac\uc5c5\ud558\ub098"]}`,
			expect:  func(t *testing.T, answered capabilities.ToolInvokeResponse) { expectSucceeded(t, answered) },
		},
		"task_invitation_list": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"task_invitation_list","result":{"invitations":[{"invitationID":"71000000-0000-4000-8000-000000000001","email":"partner@example.com","businesses":["\uc0ac\uc5c5\ud558\ub098"],"createdAt":"2026-11-08T00:00:00Z","acceptedAt":null}]}}`)},
			input:   `{}`,
			expect:  func(t *testing.T, answered capabilities.ToolInvokeResponse) { expectSucceeded(t, answered) },
		},
		"task_invitation_delete": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"task_invitation_delete","result":{"invitationID":"71000000-0000-4000-8000-000000000001"}}`)},
			input:   `{"invitationID":"71000000-0000-4000-8000-000000000001"}`,
			expect:  func(t *testing.T, answered capabilities.ToolInvokeResponse) { expectSucceeded(t, answered) },
		},
		"person_invite": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"person_invite","result":{"personID":"person-2","email":"newcomer@example.com","name":"\ubc15\uc608\uc2dc","employmentStatus":"active","temporaryPassword":"one-time-password"}}`)},
			input:   `{"email":"newcomer@example.com","name":"\ubc15\uc608\uc2dc"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"temporaryPassword":"one-time-password"`)
			},
		},
		"person_withdraw": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"person_withdraw","result":{"personID":"person-2","name":"\ubc15\uc608\uc2dc","email":"departing@example.com","isDeleted":false}}`)},
			input:   `{"personHint":"departing@example.com"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"isDeleted":false`)
			},
		},
		"person_password_reset": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"person_password_reset","result":{"personID":"person-2","email":"member2@example.com","name":"\ubc15\uc608\uc2dc","temporaryPassword":"one-time-password"}}`)},
			input:   `{"personHint":"member2@example.com"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"temporaryPassword":"one-time-password"`)
			},
		},
		"person_message_delete": {
			kind: provesBehaviour,
			reaches: map[gateBackend]*standingIn{
				admindOverHTTP:      answering(`{"people":[{"memberID":"person-2","email":"departing@example.com","name":"\ubc15\uc608\uc2dc"}]}`),
				admindOverTheSocket: answering(`{"email":"departing@example.com","buzzDeleted":4,"mattermostDeleted":1}`),
			},
			input: `{"personHint":"\ubc15\uc608\uc2dc"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"deletedCount":5`)
			},
		},
		"message_reported_delete": {
			kind: provesBehaviour,
			reaches: map[gateBackend]*standingIn{
				admindOverHTTP:      answering(`{"people":[{"memberID":"person-2","email":"departing@example.com","name":"\ubc15\uc608\uc2dc"}]}`),
				admindOverTheSocket: answering(`{"channelID":"channel-1","eventID":"event-1","alreadyGone":false}`),
			},
			input: `{"conversationID":"channel-1","messageID":"event-1","personHint":"departing@example.com","authorKey":"a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"eventID":"event-1"`)
			},
		},
		"team_list": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"team_list","result":{"count":2,"teams":[{"teamID":"team-1","name":"\ud3b8\uc9d1\ud300","parentTeamID":"","parentTeamName":"","position":0,"peopleCount":3},{"teamID":"team-2","name":"\uc601\uc5c5\ud300","parentTeamID":"","parentTeamName":"","position":1,"peopleCount":2}]}}`)},
			input:   `{}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"teamID":"team-2"`)
			},
		},
		"team_add": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"team_add","result":{"teamID":"team-3","name":"\ub514\uc790\uc778\ud300","parentTeamID":"team-1","parentTeamName":"\ud3b8\uc9d1\ud300","position":0,"peopleCount":0}}`)},
			input:   `{"name":"\ub514\uc790\uc778\ud300","parentHint":"\ud3b8\uc9d1\ud300"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"teamID":"team-3"`)
			},
		},
		"team_update": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"team_update","result":{"teamID":"team-3","name":"\ub514\uc790\uc778\uc2e4","parentTeamID":"","parentTeamName":"","position":2,"peopleCount":0}}`)},
			input:   `{"teamHint":"\ub514\uc790\uc778\ud300","name":"\ub514\uc790\uc778\uc2e4"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"position":2`)
			},
		},
		"team_delete": {
			kind:    provesCarrying,
			reaches: map[gateBackend]*standingIn{admindOverTheSocket: answering(`{"tool":"team_delete","result":{"teamID":"team-3","name":"\ub514\uc790\uc778\uc2e4","deleted":true,"peopleLeftWithNoOrganization":2}}`)},
			input:   `{"teamHint":"\ub514\uc790\uc778\uc2e4"}`,
			expect: func(t *testing.T, answered capabilities.ToolInvokeResponse) {
				expectSucceeded(t, answered)
				expectResultHolds(t, answered, `"peopleLeftWithNoOrganization":2`)
			},
		},
	}
}

// Why each tool this gate does not cover yet is uncovered. It exists so that a
// tool added tomorrow cannot quietly join them: a catalog tool in neither this
// map nor gateCases fails the gate. It shrinks to empty as cases land —
// internkim#1144.
const (
	implementedOnThePlaneToo = "implemented twice, once in Go here and once on the plane; step 4 of internkim#1254 deletes the Go handler, and the case written then is as thin as leave's"
	overIMAPAndSMTP          = "answered over IMAP and SMTP, which no stand-in here speaks yet"
	reachesLivePublicURLs    = "fetches live public URLs"
)

var toolsWithNoGateCaseYet = map[string]string{
	"desktop_handoff":        "it waits on the relay, which this gate has no stand-in for; desktop_handoff_tool_test.go drives it against one",
	"secret_request":         "it waits on the relay, which this gate has no stand-in for; secret_request_tool_test.go drives it against one",
	"browser_handoff":        "it waits on the relay, which this gate has no stand-in for; browser_handoff_tool_test.go drives it against one",
	"plugin_add":             "it fetches a repository and reaches the plugin's servers, which this gate has no stand-in for; plugin_tool_test.go drives it against scripted ones",
	"plugin_update":          "it fetches a repository and reaches the plugin's servers, which this gate has no stand-in for; plugin_tool_test.go drives it against scripted ones",
	"plugin_directory_list":  "it fetches a repository, which this gate has no stand-in for; plugin_directory_tool_test.go drives it against a scripted directory",
	"connection_request":     "it waits on the relay and reaches an authorization server, which this gate has no stand-in for; connection_tool_test.go drives it against scripted ones",
	"connection_delete":      "it reaches an authorization server, which this gate has no stand-in for; connection_tool_test.go drives it against a scripted one",
	"speech_status_get":      "it reads the host asset store, which this gate has no stand-in for; speech_tool_test.go drives it against one",
	"speech_transcribe":      "it reads through the relay and asks the speech server, which this gate has no stand-in for; speech_tool_test.go drives it against both",
	"speech_synthesize":      "it asks the speech server, which this gate has no stand-in for; speech_tool_test.go drives it against one",
	"event_add":              implementedOnThePlaneToo,
	"event_delete":           implementedOnThePlaneToo,
	"event_list":             implementedOnThePlaneToo,
	"event_update":           implementedOnThePlaneToo,
	"person_list":            implementedOnThePlaneToo,
	"task_add":               implementedOnThePlaneToo,
	"task_delete":            implementedOnThePlaneToo,
	"task_list":              implementedOnThePlaneToo,
	"task_update":            implementedOnThePlaneToo,
	"mail_attachment_read":   overIMAPAndSMTP,
	"mail_connection_start":  overIMAPAndSMTP,
	"mail_connection_status": overIMAPAndSMTP,
	"mail_mailbox_list":      overIMAPAndSMTP,
	"mail_message_list":      overIMAPAndSMTP,
	"mail_message_mark":      overIMAPAndSMTP,
	"mail_message_move":      overIMAPAndSMTP,
	"mail_message_read":      overIMAPAndSMTP,
	"mail_message_search":    overIMAPAndSMTP,
	"mail_message_send":      overIMAPAndSMTP,
	"web_fetch":              reachesLivePublicURLs,
}

func TestNoCatalogToolEscapesTheGateUnnoticed(t *testing.T) {
	covered := gateCases()

	var unaccounted []string
	for _, descriptor := range capabilityprotocol.GeneratedToolDescriptorSet() {
		_, hasCase := covered[descriptor.Name]
		_, isUncovered := toolsWithNoGateCaseYet[descriptor.Name]
		if !hasCase && !isUncovered {
			unaccounted = append(unaccounted, descriptor.Name)
		}
	}
	sort.Strings(unaccounted)
	if len(unaccounted) > 0 {
		t.Fatalf("%v joined the catalog with no gate case; write one, or name it in toolsWithNoGateCaseYet and say why in internkim#1144", unaccounted)
	}
}

func TestTheUncoveredListHoldsNothingThatIsCovered(t *testing.T) {
	covered := gateCases()
	known := map[string]bool{}
	for _, descriptor := range capabilityprotocol.GeneratedToolDescriptorSet() {
		known[descriptor.Name] = true
	}
	for name, reason := range toolsWithNoGateCaseYet {
		if _, hasCase := covered[name]; hasCase {
			t.Errorf("%s has a gate case and is still listed as uncovered", name)
		}
		if !known[name] {
			t.Errorf("%s is listed as uncovered but the catalog does not offer it", name)
		}
		if strings.TrimSpace(reason) == "" {
			t.Errorf("%s is listed as uncovered and says no reason why", name)
		}
	}
}

// A case that proves only carrying must say so, and the tool it carries for
// must be one the plane implements. Otherwise the gate would count a faked
// answer as if the tool had been tested.
func TestACarryingCaseNamesAToolThePlaneImplements(t *testing.T) {
	runsOnThePlane := map[string]bool{}
	for _, name := range toolNamesAnsweredBy(capabilityprotocol.AnsweredByRecord) {
		runsOnThePlane[name] = true
	}
	for name, gateCase := range gateCases() {
		if gateCase.kind == "" {
			t.Errorf("%s does not say what its case proves", name)
			continue
		}
		if gateCase.kind == provesCarrying && !runsOnThePlane[name] {
			t.Errorf("%s is implemented on the device, so a carrying case proves nothing about it", name)
		}
		if gateCase.kind == provesBehaviour && runsOnThePlane[name] {
			t.Errorf("%s is implemented on the plane, so this case cannot prove its behaviour", name)
		}
	}
}

func TestEveryGateCaseNamesAToolTheCatalogCarries(t *testing.T) {
	known := map[string]bool{}
	for _, descriptor := range capabilityprotocol.GeneratedToolDescriptorSet() {
		known[descriptor.Name] = true
	}
	for name := range gateCases() {
		if !known[name] {
			t.Errorf("%s has a gate case but the catalog does not offer it", name)
		}
	}
}

func TestTheCoveredCatalogToolsAnswerTheirCalls(t *testing.T) {
	for name, gateCase := range gateCases() {
		t.Run(name, func(t *testing.T) {
			service := serviceReaching(t, gateCase.reaches)

			route, hasRoute := capabilityToolRouteFor(name)
			if !hasRoute {
				t.Fatalf("%s is in the catalog and nothing serves it", name)
			}
			answered, errorValue := route.Handler(service, context.Background(), arrivingCall(name, gateCase))
			if errorValue != nil {
				t.Fatalf("%s: %v", name, errorValue)
			}
			expectAnswerKeepsItsContract(t, name, answered)
			gateCase.expect(t, answered)
		})
	}
}

// agent-browser prints the current URL for one command and a JSON snapshot for
// another, so the stand-in answers by what it was asked to do.
func savedAsPicture(path string) string {
	var encoded bytes.Buffer
	if errorValue := png.Encode(&encoded, image.NewRGBA(image.Rect(0, 0, 2, 2))); errorValue != nil {
		return errorValue.Error()
	}
	if errorValue := os.WriteFile(path, encoded.Bytes(), 0o600); errorValue != nil {
		return errorValue.Error()
	}
	return "saved"
}

func runningTheBrowser() *standingIn {
	return answeringPerCall(func(request *http.Request) (int, string) {
		asked := request.URL.Path
		switch {
		case strings.Contains(asked, "snapshot"):
			return 0, `{"success":true,"data":{"origin":"https://example.test/","snapshot":"- button \"보내기\" [ref=e1]\n- textbox \"제목\" [ref=e2]"},"error":null}`
		case strings.Contains(asked, "screenshot"):
			picturePath := filepath.Join(os.TempDir(), "gate-screenshot-"+strconv.FormatInt(time.Now().UnixNano(), 10)+".png")
			savedAsPicture(picturePath)
			return 0, `{"success":true,"data":{"path":"` + picturePath + `"},"error":null}`
		default:
			return 0, `{"success":true,"data":{},"error":null}`
		}
	})
}

// chatd carries whatever the tool asks of the company's messenger, and blueclaw
// answers who the requester is. Every message tool needs both.
func reachingTheMessenger(chatd *standingIn) map[gateBackend]*standingIn {
	return map[gateBackend]*standingIn{
		chatdOverHTTP:    chatd,
		blueclawOverHTTP: answering(memberPolicyFor("person-1", "member@example.com")),
	}
}

// A channel is changed as the person who asked: admind names their messenger
// key and the colleague a call names, and chatd answers as them.
func reachingTheMessengerAsTheRequester() map[gateBackend]*standingIn {
	return map[gateBackend]*standingIn{
		chatdOverHTTP:    answeringPerCall(answeringChannelsAsTheRequester),
		blueclawOverHTTP: answering(memberPolicyFor("person-1", "member@example.com")),
		admindOverHTTP:   answeringPerCall(answeringTheDirectory),
	}
}

func reachingAMessageAsTheRequester(message string) map[gateBackend]*standingIn {
	reaches := reachingTheMessengerAsTheRequester()
	reaches[chatdOverHTTP] = answeringPerCall(showingTheMessage(message))
	reaches[blueclawOverHTTP] = answeringPolicyAndAwaited(capabilities.AwaitedCall{})
	reaches[relayOverHTTP] = answering(`{"transfer":{"state":"ready","address":"http://store.test/signed","sizeBytes":20}}`)
	return reaches
}

func reachingTheMessengerWithNames(chatd *standingIn) map[gateBackend]*standingIn {
	reaches := reachingTheMessenger(chatd)
	reaches[admindOverHTTP] = answeringPerCall(answeringTheDirectory)
	return reaches
}

func reachingTheRelayAsTheRequester() map[gateBackend]*standingIn {
	reaches := reachingTheMessengerAsTheRequester()
	reaches[relayOverHTTP] = answering(`{}`)
	return reaches
}

func orderedByTheRequester(arriving capabilities.ToolInvokeRequest) capabilities.ToolInvokeRequest {
	arriving.Context.OrderedBy = capabilities.OrderedByRequester
	return arriving
}

func reachingTheChannelArchiveAsTheRequester() map[gateBackend]*standingIn {
	reaches := reachingTheMessengerAsTheRequester()
	reaches[admindOverTheSocket] = answeringPerCall(answeringTheChannelArchive)
	return reaches
}

func answeringTheChannelArchive(request *http.Request) (int, string) {
	if request.Method == http.MethodGet {
		return http.StatusOK, `{"channels":[{"id":"channel-7","name":"지난-행사","isPrivate":false,"archivedByName":"이샘플","archivedAt":"2026-11-30T00:00:00Z"}]}`
	}
	return http.StatusOK, `{}`
}

func answeringChannelsAsTheRequester(request *http.Request) (int, string) {
	switch {
	case strings.HasSuffix(request.URL.Path, "/requester.conversations.list"):
		return http.StatusOK, `{"conversations":[{"id":"channel-1","name":"전사-공지","kind":"group"},{"id":"dm-1","name":"박예시","kind":"dm","participantExternalIDs":["` + requesterPubkeyHex + `","` + colleaguePubkeyHex + `"]}]}`
	case strings.HasSuffix(request.URL.Path, "/message.search"):
		return http.StatusOK, `{"channelID":"channel-1","candidates":[{"messageID":"post-1","channelID":"channel-1","text":"9월 1일로 옮깁니다","editable":true}]}`
	case strings.HasSuffix(request.URL.Path, "/requester.channels.open.list"):
		return http.StatusOK, `{"channels":[{"id":"channel-2","name":"open-room","kind":"group"}]}`
	case strings.HasSuffix(request.URL.Path, "/requester.inbox.list"):
		return http.StatusOK, `{"items":[{"reason":"channel","isUnread":true,"message":{"id":"post-1","conversationID":"channel-1","authorExternalID":"` + colleaguePubkeyHex + `","body":"회의실 바뀌었습니다","postedAt":"2026-12-16T09:00:00.000Z","attachments":[]}}],"hasMoreBefore":false}`
	case strings.HasSuffix(request.URL.Path, "/requester.emoji.list"):
		return http.StatusOK, `{"emoji":[{"name":"ship-it","url":"https://buzz.example.com/media/ship-it.png"}]}`
	case strings.HasSuffix(request.URL.Path, "/requester.channel.create"):
		return http.StatusOK, `{"id":"channel-9","name":"launch","kind":"group","uninvitedExternalIDs":[]}`
	case strings.HasSuffix(request.URL.Path, "/requester.channel.members.add"):
		return http.StatusOK, `{"uninvitedExternalIDs":[]}`
	case strings.HasSuffix(request.URL.Path, "/requester.channel.change"):
		return http.StatusOK, `{"name":"전사-안내"}`
	}
	return http.StatusOK, `{}`
}

func answeringTheDirectory(request *http.Request) (int, string) {
	if strings.HasSuffix(request.URL.Path, "/directory/people") {
		return http.StatusOK, `{"people":[{"memberID":"person-2","email":"colleague@example.com","name":"박예시"}]}`
	}
	if strings.HasSuffix(request.URL.Path, "/directory/buzz-key") {
		asked, _ := io.ReadAll(request.Body)
		if strings.Contains(string(asked), "colleague@example.com") {
			return http.StatusOK, `{"pubkeyHex":"` + colleaguePubkeyHex + `"}`
		}
		return http.StatusOK, `{"pubkeyHex":"` + requesterPubkeyHex + `"}`
	}
	return http.StatusNotFound, `{}`
}

func inAChannel(arriving capabilities.ToolInvokeRequest) capabilities.ToolInvokeRequest {
	arriving.Context.Platform = "buzz"
	arriving.Context.ConversationID = "channel-1"
	arriving.Context.ConversationType = "channel"
	arriving.Context.ChannelID = "channel-1"
	arriving.Context.ChannelName = "전사-공지"
	arriving.Context.RequesterPersonID = "person-1"
	arriving.Context.RequesterPlatformUserID = requesterPubkeyHex
	return arriving
}

func memberPolicyFor(personID string, email string) string {
	// The circle the message tools require is the code's to name, so the case
	// asks for it rather than spelling it — internkim#507 renames it.
	return `{"people":[{"personID":"` + personID + `","displayName":"이샘플","emails":["` + email + `"],"circles":["member"]}]}`
}

func arrivingCall(name string, gateCase catalogGateCase) capabilities.ToolInvokeRequest {
	arriving := capabilities.ToolInvokeRequest{
		ToolName: name,
		Input:    json.RawMessage(gateCase.input),
		Context:  capabilityprotocol.ToolInvokeContext{RequesterEmail: "member@example.com"},
	}
	if gateCase.arrives == nil {
		return arriving
	}
	return gateCase.arrives(arriving)
}

// A handler answers; the caller that reaches the agent runs that answer past
// the tool's own descriptor first, and rejects it whole when the declared
// effects, schema or identity do not hold. Calling the handler alone proves
// the call was carried, never that the answer is usable, so the gate holds
// every covered tool to the same check its real caller applies.
func expectAnswerKeepsItsContract(t *testing.T, toolName string, answered capabilities.ToolInvokeResponse) {
	t.Helper()
	descriptor, isRegistered := capabilityToolDescriptorFor(toolName)
	if !isRegistered {
		t.Fatalf("%s is in the catalog and has no descriptor", toolName)
	}
	if errorValue := validateContractedCapabilityResponse(descriptor, answered, "", ""); errorValue != nil {
		t.Fatalf("%s answered something its caller refuses: %v", toolName, errorValue)
	}
}

func expectSucceeded(t *testing.T, answered capabilities.ToolInvokeResponse) {
	t.Helper()
	if answered.Outcome != capabilities.ToolOutcomeSucceeded {
		t.Fatalf("answered %s: %s", answered.Outcome, answered.Message)
	}
}

func expectResultHolds(t *testing.T, answered capabilities.ToolInvokeResponse, fragment string) {
	t.Helper()
	if !strings.Contains(string(answered.Result), fragment) {
		t.Fatalf("the result does not carry %s: %s", fragment, answered.Result)
	}
}
