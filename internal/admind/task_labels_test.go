package admind

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/llmbackend"
)

func labelledDraft() taskLabelDraft {
	return taskLabelDraft{
		Title: "Sample work",
		Businesses: []taskLabelDefinition{
			{Name: "Sample business", Description: "Work for the sample product.", Examples: []string{"Fix the sample login"}},
			{Name: "Other business", Description: "Work for client projects.", Examples: []string{"Client logo draft"}},
		},
		Types: []taskLabelDefinition{{Name: "Development", Description: "Writing or fixing code."}},
	}
}

func TestTaskLabelQuestionsJudgeEachLabelByWhatItHoldsAndWhatWasFiledUnderIt(t *testing.T) {
	set := taskLabelQuestions(labelledDraft(), defaultTaskSizeDefinitionsForLocale("ko"))

	if offered := criteriaOf(t, set.questions["size"]); len(offered) != len(defaultTaskSizeDefinitionsForLocale("ko")) {
		t.Fatalf("size options = %v", offered)
	}
	businesses := criteriaOf(t, set.questions["business"])
	if len(businesses) != 3 || businesses[noLabelFits] == nil {
		t.Fatalf("business options = %v, want each business and a way to choose none", businesses)
	}
	if sample := businesses["option1"]; sample["name"] != "Sample business" || sample["what"] != "Work for the sample product." || len(sample["examples"].([]any)) != 1 {
		t.Fatalf("a business is offered as %v, want its name, description and the work filed under it", sample)
	}

}

func TestTaskLabelQuestionsSkipAKindWithAnUndescribedLabel(t *testing.T) {
	draft := labelledDraft()
	draft.Businesses = append(draft.Businesses, taskLabelDefinition{Name: "Undescribed business", Description: " ", Examples: []string{"Filed work alone"}})

	set := taskLabelQuestions(draft, defaultTaskSizeDefinitionsForLocale("ko"))

	if _, asked := set.questions["business"]; asked {
		t.Fatal("asked for a business while one of them has no description, however much work is filed under it")
	}
	if _, asked := set.questions["type"]; !asked {
		t.Fatal("an empty business kept the described types from being asked")
	}
}

func TestTaskLabelQuestionsSkipAKindTheDraftLeavesOut(t *testing.T) {
	set := taskLabelQuestions(taskLabelDraft{Title: "Sample work"}, defaultTaskSizeDefinitionsForLocale("ko"))

	if _, asked := set.questions["business"]; asked {
		t.Fatal("asked for a business the draft names none of")
	}
	if _, asked := set.questions["type"]; asked {
		t.Fatal("asked for a type the draft names none of")
	}
}

func TestTaskLabelsTellALabelNamedNoneFromChoosingNone(t *testing.T) {
	draft := labelledDraft()
	draft.Types = append(draft.Types, taskLabelDefinition{Name: noLabelFits, Description: "A type the company really calls none."})
	set := taskLabelQuestions(draft, defaultTaskSizeDefinitionsForLocale("ko"))

	labels := taskLabelsOfAnswers(map[string]llmbackend.DecisionAnswer{"type": choiceAnswer("option2", 0.9)}, set)

	if labels.Type != noLabelFits {
		t.Fatalf("type = %q, want the label the company named none", labels.Type)
	}
}

func TestTaskLabelsKeepOnlyOfferedChoices(t *testing.T) {
	set := taskLabelQuestions(labelledDraft(), defaultTaskSizeDefinitionsForLocale("ko"))

	labels := taskLabelsOfAnswers(map[string]llmbackend.DecisionAnswer{
		"business": choiceAnswer("option9", 0.9),
		"type":     choiceAnswer("Development", 0.9),
		"size":     {Type: llmbackend.ChoiceQuestionType, Choice: "M"},
	}, set)

	if labels != (taskLabels{Size: "M"}) {
		t.Fatalf("labels = %+v, want only the offered size", labels)
	}
}

func TestTaskLabelsStayEmptyUnlessALabelIsTheProbableOne(t *testing.T) {
	set := taskLabelQuestions(labelledDraft(), defaultTaskSizeDefinitionsForLocale("ko"))
	answered := func(business string, probability float64) taskLabels {
		return taskLabelsOfAnswers(map[string]llmbackend.DecisionAnswer{
			"business": choiceAnswer(business, probability),
			"type":     choiceAnswer("option1", probability),
			"size":     {Type: llmbackend.ChoiceQuestionType, Choice: "S"},
		}, set)
	}

	if labels := answered(noLabelFits, 0.95); labels.Business != "" {
		t.Fatalf("choosing none filed the work under %q", labels.Business)
	}
	if labels := answered("option1", 0.59); labels != (taskLabels{Size: "S"}) {
		t.Fatalf("a label short of the probability floor was kept: %+v", labels)
	}
	if labels := answered("option1", 0.6); labels != (taskLabels{Business: "Sample business", Type: "Development", Size: "S"}) {
		t.Fatalf("a probable choice was dropped: %+v", labels)
	}
}

func choiceAnswer(choice string, probability float64) llmbackend.DecisionAnswer {
	return llmbackend.DecisionAnswer{Type: llmbackend.ChoiceQuestionType, Choice: choice, Probabilities: map[string]float64{choice: probability}}
}

func optionsOf(t *testing.T, question llmbackend.DecisionQuestion) map[string]string {
	t.Helper()
	options := map[string]string{}
	if len(question.Criteria) == 0 {
		return options
	}
	if errorValue := json.Unmarshal(question.Criteria, &options); errorValue != nil {
		t.Fatal(errorValue)
	}
	return options
}

func criteriaOf(t *testing.T, question llmbackend.DecisionQuestion) map[string]map[string]any {
	t.Helper()
	criteria := map[string]map[string]any{}
	if len(question.Criteria) == 0 {
		return criteria
	}
	var raw map[string]any
	if errorValue := json.Unmarshal(question.Criteria, &raw); errorValue != nil {
		t.Fatal(errorValue)
	}
	for option, criterion := range raw {
		if described, isDescribed := criterion.(map[string]any); isDescribed {
			criteria[option] = described
			continue
		}
		criteria[option] = map[string]any{"what": criterion}
	}
	return criteria
}

func TestTaskLabelsAreDecidedOnlyForAMemberTheRequestNames(t *testing.T) {
	service := newTaskAuthorizationTestService(t)
	unnamed := httptest.NewRequest(http.MethodPost, taskLabelsPath, strings.NewReader(`{"title":"Sample work"}`))
	unnamed.RemoteAddr = "198.51.100.10:443"
	unnamedResponse := httptest.NewRecorder()

	service.router().ServeHTTP(unnamedResponse, unnamed)

	if unnamedResponse.Code != http.StatusForbidden {
		t.Fatalf("a call naming nobody = %d %s", unnamedResponse.Code, unnamedResponse.Body.String())
	}

	named := httptest.NewRequest(http.MethodPost, taskLabelsPath, strings.NewReader(`{"title":"Sample work"}`))
	named.Header.Set(requesterEmailHeader, "member@example.com")
	namedResponse := httptest.NewRecorder()
	service.router().ServeHTTP(namedResponse, arrivingOnTheRequesterSocket(named))

	if namedResponse.Code != http.StatusBadGateway {
		t.Fatalf("a named member's call did not reach the decision model: %d %s", namedResponse.Code, namedResponse.Body.String())
	}
}
