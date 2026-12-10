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
	Version           string               `json:"version"`
	StandardInputText map[string]int       `json:"standardInputText"`
	AppendedArguments []string             `json:"appendedArguments"`
	OmittedFields     []string             `json:"omittedFields"`
	Places            map[Place]PlaceRules `json:"places"`
	Read              []string             `json:"read"`
	Act               []string             `json:"act"`
	ActingOptions     []string             `json:"actingOptions"`
	RefusedOptions    []string             `json:"refusedOptions"`
	Observation       Observation          `json:"observation"`
}

type PlaceRules struct {
	AppendedArguments        []string `json:"appendedArguments"`
	RefusedOptions           []string `json:"refusedOptions"`
	RefusedCommands          []string `json:"refusedCommands"`
	PictureCommands          []string `json:"pictureCommands"`
	PictureOptionsWithAValue []string `json:"pictureOptionsWithAValue"`
}

const endOfOptions = "--"

var placeNames = map[Place]string{
	TheCompanyComputer:    "the company computer",
	TheRequestersComputer: "the requester's computer",
}

func (place Place) Name() string {
	return placeNames[place]
}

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

func (program Program) actingOptionIn(arguments []string) string {
	index := slices.IndexFunc(arguments, func(argument string) bool { return names(program.ActingOptions, argument) })
	if index < 0 {
		return ""
	}
	return arguments[index]
}

func (program Program) refusalOn(place Place, programName string, arguments []string) error {
	rules := program.Places[place]
	command := arguments[0]
	if slices.Contains(rules.RefusedCommands, command) {
		return fmt.Errorf("%s %s does not run on %s, where what it makes would stay out of reach", programName, command, placeNames[place])
	}
	refused := slices.Concat(program.RefusedOptions, rules.RefusedOptions)
	options := optionsOf(arguments)
	if index := slices.IndexFunc(options, func(argument string) bool { return names(refused, argument) }); index >= 0 {
		return fmt.Errorf("%s is never run with %q on %s", programName, options[index], placeNames[place])
	}
	if !slices.Contains(rules.PictureCommands, command) {
		return nil
	}
	if word, isNamed := rules.wordNamingAFile(arguments); isNamed {
		return fmt.Errorf("%s %s takes only its options on %s, where a word such as %q would name a file it writes; the picture comes back attached", programName, command, placeNames[place], word)
	}
	return nil
}

func optionsOf(arguments []string) []string {
	if index := slices.Index(arguments, endOfOptions); index >= 0 {
		return arguments[:index]
	}
	return arguments
}

func (rules PlaceRules) wordNamingAFile(arguments []string) (string, bool) {
	for index := 1; index < len(arguments); index++ {
		if slices.Contains(rules.PictureOptionsWithAValue, arguments[index]) {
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
	return slices.Contains(call.program().Places[call.Place].PictureCommands, call.Arguments[0])
}

func (program Program) appendedArgumentsOn(place Place) []string {
	return slices.Concat(program.AppendedArguments, program.Places[place].AppendedArguments)
}
