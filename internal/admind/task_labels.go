package admind

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"strings"

	"github.com/yeomyeonggeori/internkim/internal/llmbackend"
)

// Jev's Choice question accepts at most 32 criteria.
const largestTaskLabelChoice = 32

const noLabelFits = "none"

const leastProbabilityToChooseALabel = 0.6

type taskLabelDefinition struct {
	Name        string   `json:"name"`
	Description string   `json:"description"`
	Examples    []string `json:"examples"`
}

type taskLabelDraft struct {
	Title      string                `json:"title"`
	Note       string                `json:"note"`
	Businesses []taskLabelDefinition `json:"businesses"`
	Types      []taskLabelDefinition `json:"types"`
}

type taskWork struct {
	Title string `json:"title"`
	Note  string `json:"note"`
}

type taskLabels struct {
	Business string `json:"business"`
	Type     string `json:"type"`
	Size     string `json:"size"`
}

type taskLabelQuestionSet struct {
	questions     map[string]llmbackend.DecisionQuestion
	labelOfOption map[string]map[string]string
}

type taskLabelDecision struct {
	Answers map[string]llmbackend.DecisionAnswer `json:"answers"`
}

func (service *Service) answerTaskLabels(responseWriter http.ResponseWriter, request *http.Request) {
	var draft taskLabelDraft
	if errorValue := json.NewDecoder(http.MaxBytesReader(responseWriter, request.Body, recordToolInputCeiling)).Decode(&draft); errorValue != nil {
		http.Error(responseWriter, "a task's labels are decided from its title, its note and the company's labels", http.StatusBadRequest)
		return
	}
	labels, errorValue := service.decideTaskLabels(request.Context(), draft)
	if errorValue != nil {
		http.Error(responseWriter, errorValue.Error(), http.StatusBadGateway)
		return
	}
	service.writeJSON(responseWriter, labels)
}

func (service *Service) decideTaskLabels(ctx context.Context, draft taskLabelDraft) (taskLabels, error) {
	set := taskLabelQuestions(draft, defaultTaskSizeDefinitionsForLocale(service.adminLocale()))
	state, errorValue := json.Marshal(map[string]taskWork{"task": {Title: draft.Title, Note: draft.Note}})
	if errorValue != nil {
		return taskLabels{}, errorValue
	}
	requestDocument, errorValue := json.Marshal(map[string]any{"state": json.RawMessage(state), "questions": set.questions})
	if errorValue != nil {
		return taskLabels{}, errorValue
	}
	responseDocument, errorValue := service.callCapabilityLLM(ctx, "/v1/llm/decide", requestDocument)
	if errorValue != nil {
		return taskLabels{}, errorValue
	}
	var decision taskLabelDecision
	if errorValue := json.Unmarshal(responseDocument, &decision); errorValue != nil {
		return taskLabels{}, fmt.Errorf("the decision model answered something that is not a decision: %w", errorValue)
	}
	return taskLabelsOfAnswers(decision.Answers, set), nil
}

func taskLabelQuestions(draft taskLabelDraft, sizes []taskSizeDefinition) taskLabelQuestionSet {
	set := taskLabelQuestionSet{
		questions: map[string]llmbackend.DecisionQuestion{
			"size": llmbackend.ChoiceQuestion(
				"How much effort this work takes, judged against the company's size rubric. A deadline span is not effort.",
				taskSizeCriteria(sizes),
			),
		},
		labelOfOption: map[string]map[string]string{},
	}
	set.ask("business", "Which of the company's businesses this work is for.", "None of these businesses clearly owns this work, or more than one of them could.", draft.Businesses)
	set.ask("type", "Which of the company's registered types this work is.", "None of the company's registered types clearly fits this work.", draft.Types)
	return set
}

func (set taskLabelQuestionSet) ask(name string, instructions string, noLabelFitsCriterion string, labels []taskLabelDefinition) {
	if len(labels) == 0 || len(labels) >= largestTaskLabelChoice {
		return
	}
	criteria := map[string]llmbackend.OptionCriterion{noLabelFits: {What: noLabelFitsCriterion}}
	labelOfOption := map[string]string{}
	for index, label := range labels {
		if strings.TrimSpace(label.Description) == "" {
			return
		}
		option := fmt.Sprintf("option%d", index+1)
		criteria[option] = llmbackend.OptionCriterion{Name: label.Name, What: strings.TrimSpace(label.Description), Examples: label.Examples}
		labelOfOption[option] = label.Name
	}
	set.questions[name] = llmbackend.DescribedChoiceQuestion(instructions, criteria)
	set.labelOfOption[name] = labelOfOption
}

func taskSizeCriteria(sizes []taskSizeDefinition) map[string]string {
	criteria := map[string]string{}
	for _, size := range sizes {
		criteria[size.Name] = fmt.Sprintf("at most %d hours; development: %s; other work: %s; %s", size.MaxHours, size.DevelopmentExample, size.OtherExample, size.Note)
	}
	return criteria
}

func taskLabelsOfAnswers(answers map[string]llmbackend.DecisionAnswer, set taskLabelQuestionSet) taskLabels {
	return taskLabels{
		Business: set.probablyChosenLabel(answers, "business"),
		Type:     set.probablyChosenLabel(answers, "type"),
		Size:     chosenOption(answers, set.questions, "size"),
	}
}

func chosenOption(answers map[string]llmbackend.DecisionAnswer, questions map[string]llmbackend.DecisionQuestion, name string) string {
	question, asked := questions[name]
	if !asked {
		return ""
	}
	var options map[string]json.RawMessage
	if json.Unmarshal(question.Criteria, &options) != nil {
		return ""
	}
	choice := answers[name].Choice
	if _, offered := options[choice]; !offered {
		log.Printf("task.labels_choice_unoffered: question=%s choice=%q", name, choice)
		return ""
	}
	return choice
}

func (set taskLabelQuestionSet) probablyChosenLabel(answers map[string]llmbackend.DecisionAnswer, name string) string {
	choice, isChosen := answers[name].AsChoice()
	if !isChosen || choice.Choice == noLabelFits || choice.Probabilities[choice.Choice] < leastProbabilityToChooseALabel {
		return ""
	}
	label, isOffered := set.labelOfOption[name][choice.Choice]
	if !isOffered {
		log.Printf("task.labels_choice_unoffered: question=%s choice=%q", name, choice.Choice)
	}
	return label
}
