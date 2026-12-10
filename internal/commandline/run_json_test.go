package commandline

import (
	"encoding/json"
	"errors"
	"reflect"
	"testing"
)

func TestARunReadsBackAsTheRunThatWasWritten(t *testing.T) {
	open, _ := NewCall(KindAct, "agent-browser", []string{"open", "https://example.com"}, TheCompanyComputer)
	snapshot, _ := NewCall(KindRead, "agent-browser", []string{"snapshot"}, TheCompanyComputer)
	written := Run{
		Steps: []Step{
			{Call: open, Answer: Answer{Output: `{"success":true,"data":{}}`}},
			{Call: snapshot.Shallower(2), Answer: Answer{Output: `{"success":false,"error":"gone"}`, Usage: "Usage: snapshot"}, Note: "shallower", Picture: []byte("\x89PNG"), PictureType: "image/png"},
		},
		Planned:      3,
		Failure:      "gone",
		Interruption: errors.New("the page went away"),
		IsHeld:       true,
		Screen:       "the screen after the last act",
	}

	document, errorValue := json.Marshal(written)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	var read Run
	if errorValue := json.Unmarshal(document, &read); errorValue != nil {
		t.Fatal(errorValue)
	}

	if !reflect.DeepEqual(read.Steps, written.Steps) || read.Interruption.Error() != written.Interruption.Error() || read.Report("x") != written.Report("x") {
		t.Fatalf("wrote %+v and read back %+v from %s", written, read, document)
	}
	read.Steps, read.Interruption, written.Steps, written.Interruption = nil, nil, nil, nil
	if !reflect.DeepEqual(read, written) {
		t.Fatalf("wrote %+v and read back %+v", written, read)
	}
}

func TestARunWithoutAnInterruptionReadsBackWithout(t *testing.T) {
	var read Run
	if errorValue := json.Unmarshal([]byte(`{"planned":1}`), &read); errorValue != nil || read.Interruption != nil || read.Planned != 1 {
		t.Fatalf("read %+v, %v", read, errorValue)
	}
}
