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

const (
	textByStandardInput = "standardInput"
	textByLastArgument  = "lastArgument"
)

type Program struct {
	Version           string               `json:"version"`
	TextTravelsBy     string               `json:"textTravelsBy"`
	AppendedArguments []string             `json:"appendedArguments"`
	OmittedFields     []string             `json:"omittedFields"`
	Places            map[Place]PlaceRules `json:"places"`
	Read              []string             `json:"read"`
	Act               []string             `json:"act"`
	RefusedOptions    []string             `json:"refusedOptions"`
	Observation       Observation          `json:"observation"`
}

type PlaceRules struct {
	AppendedArguments []string `json:"appendedArguments"`
	RefusedOptions    []string `json:"refusedOptions"`
	RefusedCommands   []string `json:"refusedCommands"`
	OptionsOnly       []string `json:"optionsOnly"`
}

var placeNames = map[Place]string{
	TheCompanyComputer:    "the company computer",
	TheRequestersComputer: "the requester's computer",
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

func (program Program) refusalOn(place Place, programName string, arguments []string) error {
	rules := program.Places[place]
	command := arguments[0]
	if slices.Contains(rules.RefusedCommands, command) {
		return fmt.Errorf("%s %s does not run on %s, where what it makes would stay out of reach", programName, command, placeNames[place])
	}
	refused := slices.Concat(program.RefusedOptions, rules.RefusedOptions)
	if index := slices.IndexFunc(arguments, func(argument string) bool { return names(refused, argument) }); index >= 0 {
		return fmt.Errorf("%s is never run with %q here", programName, arguments[index])
	}
	if !slices.Contains(rules.OptionsOnly, command) {
		return nil
	}
	if index := slices.IndexFunc(arguments[1:], func(argument string) bool { return !strings.HasPrefix(argument, "-") }); index >= 0 {
		return fmt.Errorf("%s %s takes only its options on %s, where a word such as %q would name a file it writes; the picture comes back attached", programName, command, placeNames[place], arguments[1+index])
	}
	return nil
}

func (program Program) appendedArgumentsOn(place Place) []string {
	return slices.Concat(program.AppendedArguments, program.Places[place].AppendedArguments)
}
