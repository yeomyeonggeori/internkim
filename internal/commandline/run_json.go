package commandline

import (
	"encoding/json"
	"errors"
)

type stepDocument struct {
	Program     string   `json:"program"`
	Arguments   []string `json:"arguments"`
	Text        string   `json:"text,omitempty"`
	Place       Place    `json:"place,omitempty"`
	Line        []string `json:"line"`
	Answer      Answer   `json:"answer"`
	Note        string   `json:"note,omitempty"`
	Picture     []byte   `json:"picture,omitempty"`
	PictureType string   `json:"pictureType,omitempty"`
}

type runDocument struct {
	Steps        []Step `json:"steps,omitempty"`
	Planned      int    `json:"planned"`
	Failure      string `json:"failure,omitempty"`
	Interruption string `json:"interruption,omitempty"`
	IsHeld       bool   `json:"isHeld,omitempty"`
	Screen       string `json:"screen,omitempty"`
}

func (step Step) MarshalJSON() ([]byte, error) {
	return json.Marshal(stepDocument{
		Program:     step.Call.Program,
		Arguments:   step.Call.Arguments,
		Text:        step.Call.Text,
		Place:       step.Call.Place,
		Line:        step.Call.Line,
		Answer:      step.Answer,
		Note:        step.Note,
		Picture:     step.Picture,
		PictureType: step.PictureType,
	})
}

func (step *Step) UnmarshalJSON(document []byte) error {
	var read stepDocument
	if errorValue := json.Unmarshal(document, &read); errorValue != nil {
		return errorValue
	}
	*step = Step{
		Call:        Call{Program: read.Program, Arguments: read.Arguments, Text: read.Text, Place: read.Place, Line: read.Line},
		Answer:      read.Answer,
		Note:        read.Note,
		Picture:     read.Picture,
		PictureType: read.PictureType,
	}
	return nil
}

func (run Run) MarshalJSON() ([]byte, error) {
	document := runDocument{Steps: run.Steps, Planned: run.Planned, Failure: run.Failure, IsHeld: run.IsHeld, Screen: run.Screen}
	if run.Interruption != nil {
		document.Interruption = run.Interruption.Error()
	}
	return json.Marshal(document)
}

func (run *Run) UnmarshalJSON(document []byte) error {
	var read runDocument
	if errorValue := json.Unmarshal(document, &read); errorValue != nil {
		return errorValue
	}
	*run = Run{Steps: read.Steps, Planned: read.Planned, Failure: read.Failure, IsHeld: read.IsHeld, Screen: read.Screen}
	if read.Interruption != "" {
		run.Interruption = errors.New(read.Interruption)
	}
	return nil
}
