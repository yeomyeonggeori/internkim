package commandline

import (
	"slices"
	"strings"
)

func (call Call) FirstOperand() string {
	operands := call.operandIndexes()
	if len(operands) == 0 {
		return ""
	}
	return call.Arguments[operands[0]]
}

func (call Call) Files() []string {
	files := []string{}
	for _, index := range call.fileIndexes() {
		files = append(files, call.Arguments[index])
	}
	return files
}

func (call Call) WithFilesAt(pathOf func(file string) (string, error)) (Call, error) {
	placed := call
	placed.Arguments = slices.Clone(call.Arguments)
	for _, index := range call.fileIndexes() {
		path, errorValue := pathOf(call.Arguments[index])
		if errorValue != nil {
			return Call{}, errorValue
		}
		placed.Arguments[index] = path
	}
	return placed, nil
}

func (call Call) fileIndexes() []int {
	operandsBefore, namesFiles := call.program().OperandsBeforeFiles[call.Arguments[0]]
	operands := call.operandIndexes()
	if !namesFiles || len(operands) < operandsBefore {
		return nil
	}
	return operands[operandsBefore:]
}

func (call Call) operandIndexes() []int {
	optionsEnd := len(optionsOf(call.Arguments))
	operands := []int{}
	for index := 1; index < len(call.Arguments); index++ {
		isOption := index < optionsEnd && strings.HasPrefix(call.Arguments[index], "-")
		if index != optionsEnd && !isOption {
			operands = append(operands, index)
		}
	}
	return operands
}
