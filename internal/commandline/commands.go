package commandline

import (
	_ "embed"
	"encoding/json"
	"fmt"
	"slices"
	"sort"
	"strings"
)

//go:embed commands.json
var commandsDocument []byte

type Program struct {
	Version                  string            `json:"version"`
	StandardInputText        map[string]int    `json:"standardInputText"`
	OperandsBeforeFiles      map[string]int    `json:"operandsBeforeFiles"`
	AppendedArguments        []string          `json:"appendedArguments"`
	OmittedFields            []string          `json:"omittedFields"`
	Outlined                 bool              `json:"outlined"`
	Read                     []string          `json:"read"`
	Act                      []string          `json:"act"`
	Refused                  []RefusedCommands `json:"refused"`
	ActingOptions            []string          `json:"actingOptions"`
	RefusedOptions           []string          `json:"refusedOptions"`
	PictureCommands          []string          `json:"pictureCommands"`
	PictureOptionsWithAValue []string          `json:"pictureOptionsWithAValue"`
	Observation              Observation       `json:"observation"`
}

type RefusedCommands struct {
	Because  string   `json:"because"`
	Commands []string `json:"commands"`
}

const endOfOptions = "--"

var Programs = mustReadPrograms()

func mustReadPrograms() map[string]Program {
	var document struct {
		Programs map[string]Program `json:"programs"`
	}
	if errorValue := json.Unmarshal(commandsDocument, &document); errorValue != nil {
		panic("internal/commandline/commands.json: " + errorValue.Error())
	}
	return document.Programs
}

func ProgramNames() []string {
	names := make([]string, 0, len(Programs))
	for name := range Programs {
		names = append(names, name)
	}
	sort.Strings(names)
	return names
}

func (program Program) Acts(command string) bool {
	return slices.Contains(program.Act, command)
}

func (program Program) reasonItRefuses(command string) string {
	for _, refused := range program.Refused {
		if slices.Contains(refused.Commands, command) {
			return refused.Because
		}
	}
	return ""
}

func (program Program) actingOptionIn(arguments []string) string {
	index := slices.IndexFunc(arguments, func(argument string) bool { return names(program.ActingOptions, argument) })
	if index < 0 {
		return ""
	}
	return arguments[index]
}

func (program Program) refusalOf(programName string, arguments []string) error {
	options := optionsOf(arguments)
	if index := slices.IndexFunc(options, func(argument string) bool { return names(program.RefusedOptions, argument) }); index >= 0 {
		return fmt.Errorf("%s is never run with %q", programName, options[index])
	}
	if !slices.Contains(program.PictureCommands, arguments[0]) {
		return nil
	}
	if word, isNamed := program.wordNamingAFile(arguments); isNamed {
		return fmt.Errorf("%s %s takes only its options: a word such as %q would name a file it writes, and the picture comes back attached", programName, arguments[0], word)
	}
	return nil
}

func optionsOf(arguments []string) []string {
	if index := slices.Index(arguments, endOfOptions); index >= 0 {
		return arguments[:index]
	}
	return arguments
}

func (program Program) wordNamingAFile(arguments []string) (string, bool) {
	for index := 1; index < len(arguments); index++ {
		if slices.Contains(program.PictureOptionsWithAValue, arguments[index]) {
			index++
			continue
		}
		if !strings.HasPrefix(arguments[index], "-") {
			return arguments[index], true
		}
	}
	return "", false
}

func (call Call) WritesAPicture() bool {
	return slices.Contains(call.program().PictureCommands, call.Arguments[0])
}
