package commandline

import "fmt"

const LongestScript = 20

func NewCalls(kind Kind, programName string, commandLines [][]string, text string, place Place) ([]Call, error) {
	if len(commandLines) == 0 {
		return nil, fmt.Errorf("commands is empty; give at least one command line, for example [[\"snapshot\"]]")
	}
	if len(commandLines) > LongestScript {
		return nil, fmt.Errorf("commands holds %d command lines and one call runs at most %d; split them across calls", len(commandLines), LongestScript)
	}
	calls := make([]Call, 0, len(commandLines))
	for index, arguments := range commandLines {
		call, errorValue := NewCall(kind, programName, arguments, textOfLine(index, len(commandLines), text), place)
		if errorValue != nil {
			return nil, fmt.Errorf("command line %d of %d, nothing was run: %w", index+1, len(commandLines), errorValue)
		}
		calls = append(calls, call)
	}
	return calls, nil
}

func textOfLine(index int, count int, text string) string {
	if index == count-1 {
		return text
	}
	return ""
}
