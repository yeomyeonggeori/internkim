package capabilityd

import (
	"encoding/json"
	"fmt"
	"maps"
	"slices"
	"strings"
)

type messageQuestion struct {
	InteractionID    string                  `json:"interactionID"`
	Kind             string                  `json:"kind"`
	TargetExternalID string                  `json:"targetExternalID"`
	Options          []messageQuestionOption `json:"options"`
	Card             json.RawMessage         `json:"card,omitempty"`
	Resolution       *struct {
		Key string `json:"key"`
	} `json:"resolution"`
}

type messageQuestionOption struct {
	Key           string `json:"key"`
	Label         string `json:"label"`
	IsRecommended bool   `json:"isRecommended"`
	Press         struct {
		Values map[string]any         `json:"values"`
		Fields []messageQuestionField `json:"fields"`
	} `json:"press"`
}

type messageQuestionField struct {
	Name    string   `json:"name"`
	Choices []string `json:"choices,omitempty"`
}

type messageQuestionFieldFilled struct {
	Name   string   `json:"name"`
	Values []string `json:"values"`
}

func (option messageQuestionOption) hintIdentifiers() []string { return []string{option.Key} }

func (option messageQuestionOption) hintRank(hint string) int {
	if normalizedHintValue(hint) != normalizedHintValue(option.Label) {
		return 0
	}
	return 1
}

func (option messageQuestionOption) hintNearness(string) float64 { return 0 }

func (question messageQuestion) optionNamed(optionHint string) (messageQuestionOption, error) {
	resolution := resolveHint(optionHint, question.Options, nil)
	if resolution.Outcome == hintResolved {
		return resolution.Match, nil
	}
	return messageQuestionOption{}, fmt.Errorf("%q is not one option of this question. Pass the key of one of: %s", optionHint, question.optionsOffered())
}

func (question messageQuestion) optionsOffered() string {
	offered := make([]string, 0, len(question.Options))
	for _, option := range question.Options {
		offered = append(offered, option.offered())
	}
	return strings.Join(offered, "; ")
}

func (option messageQuestionOption) offered() string {
	named := fmt.Sprintf("%s (%s)", option.Key, option.Label)
	if len(option.Press.Fields) == 0 {
		return named
	}
	return named + " with fields " + option.fieldsOffered()
}

func (option messageQuestionOption) fieldsOffered() string {
	offered := make([]string, 0, len(option.Press.Fields))
	for _, field := range option.Press.Fields {
		if len(field.Choices) == 0 {
			offered = append(offered, field.Name)
			continue
		}
		offered = append(offered, field.Name+" ["+strings.Join(field.Choices, ", ")+"]")
	}
	return strings.Join(offered, ", ")
}

func (option messageQuestionOption) valuesFilledIn(filled []messageQuestionFieldFilled) (map[string]any, error) {
	values := maps.Clone(option.Press.Values)
	for _, entry := range filled {
		position := slices.IndexFunc(option.Press.Fields, func(field messageQuestionField) bool { return field.Name == entry.Name })
		if position < 0 {
			return nil, fmt.Errorf("%q is not a field of the option %s, which takes: %s", entry.Name, option.Key, firstNonEmpty(option.fieldsOffered(), "no fields"))
		}
		value, errorValue := option.Press.Fields[position].valueOf(entry.Values)
		if errorValue != nil {
			return nil, errorValue
		}
		values[entry.Name] = value
	}
	return values, nil
}

func (field messageQuestionField) valueOf(values []string) (any, error) {
	if len(field.Choices) == 0 {
		if len(values) != 1 {
			return nil, fmt.Errorf("the field %s takes one text", field.Name)
		}
		return values[0], nil
	}
	for _, value := range values {
		if !slices.Contains(field.Choices, value) {
			return nil, fmt.Errorf("the field %s takes only: %s", field.Name, strings.Join(field.Choices, ", "))
		}
	}
	return values, nil
}
