package capabilityd

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

const aSkillInventory = `{"skills":[{"name":"mail","path":"/skills/mail","toolReferences":["mail_message_send"]},{"name":"calendar","path":"/skills/calendar"}],"unavailableSkills":[{"name":"browser","path":"/skills/browser","missingEnvironmentVariables":["BROWSER_KEY"]}]}`

func aLearnedSkillAt(version int) string {
	return fmt.Sprintf(`{"audience":"workspace","createdAt":"2026-12-30T01:00:00Z","description":"회의록","evidenceIDs":["run-1"],"id":"skill-1","instruction":"결정부터 적는다","protected":false,"state":"offered","status":"active","updatedAt":"2026-12-30T01:00:00Z","verification":"rehearsed","version":%d}`, version)
}

var threeVersionsOfALearnedSkill = `{"skills":[` + aLearnedSkillAt(1) + "," + aLearnedSkillAt(3) + "," + aLearnedSkillAt(2) + "]}"

func readSkillPage(t *testing.T, input string) personaSkillPage {
	t.Helper()
	admind := &admindRunsForTest{answers: map[string]string{personaSkillListAdmindPath: aSkillInventory}}
	answer, errorValue := admind.service(t).invokePersonaSkillListTool(context.Background(), recordRequestOf(personaSkillListToolName, input))
	var page personaSkillPage
	if errorValue != nil || answer.Outcome != capabilities.ToolOutcomeSucceeded || json.Unmarshal(answer.Result, &page) != nil {
		t.Fatalf("%q answered %+v (%v)", input, answer, errorValue)
	}
	return page
}

func TestSkillListIsReadToItsEndAndSaysWhatASkillLacks(t *testing.T) {
	first := readSkillPage(t, `{"limit":2}`)
	if first.TotalCount != 3 || len(first.Skills) != 2 || first.Skills[0].Name != "browser" || first.Skills[0].IsLoaded || first.Skills[0].MissingEnvironmentVariables[0] != "BROWSER_KEY" || !first.Skills[1].IsLoaded {
		t.Fatalf("the first page reads as %+v", first)
	}
	second := readSkillPage(t, `{"limit":2,"cursor":"`+first.NextCursor+`"}`)
	if len(second.Skills) != 1 || second.Skills[0].Name != "mail" || second.NextCursor != "" {
		t.Fatalf("the second page reads as %+v", second)
	}
}

func TestSkillListIsRefusedToAMember(t *testing.T) {
	admind := &admindRunsForTest{
		answers: map[string]string{personaSkillListAdmindPath: "the skill inventory is an administrator's view"},
		refuses: map[string]int{personaSkillListAdmindPath: http.StatusForbidden},
	}
	answer, errorValue := admind.service(t).invokePersonaSkillListTool(context.Background(), recordRequestOf(personaSkillListToolName, ""))
	if errorValue != nil || answer.Outcome != capabilities.ToolOutcomeDenied {
		t.Fatalf("a member's read answered %+v (%v)", answer, errorValue)
	}
}

func TestALearnedSkillComesWithOnlyItsOwnVersionsNewestFirst(t *testing.T) {
	admind := &admindRunsForTest{answers: map[string]string{"/agent-learning/api/skills/skill-1": threeVersionsOfALearnedSkill}}

	answer, errorValue := admind.service(t).invokePersonaLearnedSkillGetTool(context.Background(), recordRequestOf(personaLearnedSkillGetToolName, `{"id":"skill-1"}`))

	if errorValue != nil || len(admind.reached) != 1 || admind.reached[0] != "/agent-learning/api/skills/skill-1?includeHistory=true" {
		t.Fatalf("the read reached %v (%v)", admind.reached, errorValue)
	}
	if `{"versions":[`+aLearnedSkillAt(3)+","+aLearnedSkillAt(2)+","+aLearnedSkillAt(1)+"]}" != string(answer.Result) {
		t.Fatalf("the versions read as %s", answer.Result)
	}
}
