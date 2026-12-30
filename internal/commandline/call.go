package commandline

import (
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
)

type Kind string

const (
	KindRead Kind = "read"
	KindAct  Kind = "act"
)

type Call struct {
	Program   string   `json:"program"`
	Arguments []string `json:"arguments"`
	Text      string   `json:"text,omitempty"`
	Line      []string `json:"-"`
}

type Answer struct {
	Output  string `json:"output,omitempty"`
	Usage   string `json:"usage,omitempty"`
	Refusal string `json:"refusal,omitempty"`
}

func (call Call) UsageHeading() string {
	return call.Program + " " + call.Arguments[0] + " --help"
}

const readsStandardInput = "--stdin"

var ErrChangesWhatItRunsOn = errors.New("changes what it runs on")

func NewCall(kind Kind, programName string, line []string) (Call, error) {
	program, isKnown := Programs[programName]
	if !isKnown {
		return Call{}, fmt.Errorf("%q is not a program this tool runs; program is one of: %s", programName, strings.Join(ProgramNames(), ", "))
	}
	if len(line) == 0 {
		return Call{}, errors.New("a command line is empty; its first word is the command, for example [\"snapshot\"]")
	}
	arguments, text, carriesText := program.textOutOf(line)
	if errorValue := program.kindRefusal(kind, programName, arguments); errorValue != nil {
		return Call{}, errorValue
	}
	if errorValue := program.refusalOf(programName, arguments); errorValue != nil {
		return Call{}, errorValue
	}
	sized := program.Observation.sized(arguments)
	call := Call{Program: programName, Arguments: withOptions(sized, program.AppendedArguments...), Line: slices.Clone(sized)}
	if !carriesText {
		return call, nil
	}
	call.Arguments = withOptions(call.Arguments, readsStandardInput)
	call.Text = text
	return call, nil
}

func withOptions(arguments []string, options ...string) []string {
	end := len(optionsOf(arguments))
	return slices.Concat(arguments[:end], options, arguments[end:])
}

func (program Program) textOutOf(line []string) ([]string, string, bool) {
	index, isWrittenText := program.StandardInputText[line[0]]
	if !isWrittenText || index >= len(line) || strings.HasPrefix(line[index], "-") {
		return line, "", false
	}
	return slices.Delete(slices.Clone(line), index, index+1), line[index], true
}

func (program Program) kindRefusal(kind Kind, programName string, arguments []string) error {
	command := arguments[0]
	if !program.isOfKind(kind, command) {
		return program.wrongCommand(programName, kind, command)
	}
	if option := program.actingOptionIn(arguments); kind == KindRead && option != "" {
		return fmt.Errorf("%s %q with %q %w", programName, command, option, ErrChangesWhatItRunsOn)
	}
	return nil
}

func (program Program) isOfKind(kind Kind, command string) bool {
	return slices.Contains(program.commandsOf(kind), command)
}

func (program Program) wrongCommand(programName string, kind Kind, command string) error {
	if kind == KindRead && program.Acts(command) {
		return fmt.Errorf("%s %q %w", programName, command, ErrChangesWhatItRunsOn)
	}
	if because := program.reasonItRefuses(command); because != "" {
		return fmt.Errorf("%s %q is never run here: %s", programName, command, because)
	}
	return fmt.Errorf("%q is not a %s command; the first word is one of: %s", command, programName, strings.Join(program.commandsOf(kind), ", "))
}

func (program Program) commandsOf(kind Kind) []string {
	if kind == KindRead {
		return program.Read
	}
	return slices.Concat(program.Act, program.Read)
}

type Envelope struct {
	OK      bool         `json:"ok"`
	Success bool         `json:"success"`
	Code    string       `json:"code"`
	Data    EnvelopeData `json:"data"`
	Error   struct {
		Disposition disposition `json:"disposition"`
	} `json:"error"`
}

type disposition struct {
	Delivery string `json:"delivery"`
}

func (envelope *Envelope) UnmarshalJSON(document []byte) error {
	type fields Envelope
	var read fields
	errorValue := json.Unmarshal(document, &read)
	var mistyped *json.UnmarshalTypeError
	if errors.As(errorValue, &mistyped) && strings.HasPrefix(mistyped.Field, "error") {
		errorValue = nil
	}
	*envelope = Envelope(read)
	return errorValue
}

type EnvelopeData struct {
	SnapshotID  string `json:"snapshot_id"`
	Application string `json:"app"`
	Path        string `json:"path"`
	Window      struct {
		ID string `json:"id"`
	} `json:"window"`
	Disposition disposition `json:"disposition"`
}

func (data *EnvelopeData) UnmarshalJSON(document []byte) error {
	type fields EnvelopeData
	var read fields
	if json.Unmarshal(document, &read) == nil {
		*data = EnvelopeData(read)
	}
	return nil
}

func (envelope Envelope) Succeeded() bool {
	return envelope.OK || envelope.Success
}

const deliveryOfNothing = "not_delivered"

func (envelope Envelope) MayHaveLanded() bool {
	if envelope.Succeeded() {
		return envelope.Data.Disposition.Delivery != deliveryOfNothing
	}
	return envelope.Error.Disposition.Delivery != "" && envelope.Error.Disposition.Delivery != deliveryOfNothing
}

type Screenshot struct {
	PNGBase64 string
	Remainder string
}

func ReadEnvelope(output string) (Envelope, error) {
	var envelope Envelope
	if errorValue := json.Unmarshal([]byte(lastLineOf(output)), &envelope); errorValue != nil {
		return Envelope{}, errors.New("the program answered something other than its json envelope: " + truncated(output))
	}
	return envelope, nil
}

func ScreenshotOf(output string) (Screenshot, bool) {
	var envelope map[string]json.RawMessage
	if json.Unmarshal([]byte(lastLineOf(output)), &envelope) != nil {
		return Screenshot{}, false
	}
	var data map[string]json.RawMessage
	if json.Unmarshal(envelope["data"], &data) != nil {
		return Screenshot{}, false
	}
	var picture, format string
	if json.Unmarshal(data["data"], &picture) != nil || json.Unmarshal(data["format"], &format) != nil {
		return Screenshot{}, false
	}
	if picture == "" || format != "png" {
		return Screenshot{}, false
	}
	delete(data, "data")
	envelope["data"], _ = json.Marshal(data)
	remainder, _ := json.Marshal(envelope)
	return Screenshot{PNGBase64: picture, Remainder: string(remainder)}, true
}

func lastLineOf(output string) string {
	trimmed := strings.TrimSpace(output)
	if index := strings.LastIndexByte(trimmed, '\n'); index >= 0 {
		return strings.TrimSpace(trimmed[index+1:])
	}
	return trimmed
}

const longestQuotedOutput = 400

func truncated(output string) string {
	trimmed := strings.TrimSpace(output)
	if len(trimmed) <= longestQuotedOutput {
		return trimmed
	}
	return trimmed[:longestQuotedOutput] + "…"
}
