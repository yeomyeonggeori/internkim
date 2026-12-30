package commandline

import (
	"os"
	"os/exec"
	"regexp"
	"slices"
	"strings"
	"sync"
	"testing"
)

var executableByProgram = map[string]string{
	"agent-browser": os.Getenv("INTERNKIM_AGENT_BROWSER_PATH"),
	"agent-desktop": os.Getenv("INTERNKIM_AGENT_DESKTOP_PATH"),
}

var wordInHelp = regexp.MustCompile("[a-z][a-z0-9-]+")

func TestEveryCommandAProgramHasIsReadActedOrRefusedForAReason(t *testing.T) {
	for _, program := range ProgramNames() {
		t.Run(program, func(t *testing.T) {
			executable := executableByProgram[program]
			if executable == "" {
				t.Skipf("no setting in tools/environment.json names the pinned %s whose commands are compared", program)
			}
			has := commandsTheProgramHas(t, executable)
			classified := Programs[program].classifiedCommands()
			for _, command := range has {
				if !slices.Contains(classified, command) {
					t.Errorf("%s has %q, and commands.json neither runs it nor says why not", program, command)
				}
			}
			for _, command := range classified {
				if !slices.Contains(has, command) {
					t.Errorf("commands.json names %q, which %s does not have", command, program)
				}
			}
		})
	}
}

func TestACommandIsClassifiedOnce(t *testing.T) {
	for _, program := range ProgramNames() {
		classified := Programs[program].classifiedCommands()
		slices.Sort(classified)
		if once := slices.Compact(slices.Clone(classified)); len(once) != len(classified) {
			t.Errorf("%s classifies a command twice: %v", program, classified)
		}
	}
}

func (program Program) classifiedCommands() []string {
	commands := slices.Concat(program.Read, program.Act)
	for _, refused := range program.Refused {
		commands = append(commands, refused.Commands...)
	}
	return commands
}

func commandsTheProgramHas(t *testing.T, executable string) []string {
	t.Helper()
	help, errorValue := exec.Command(executable, "--help").Output()
	if errorValue != nil {
		t.Fatalf("%s --help: %v", executable, errorValue)
	}
	words := wordInHelp.FindAllString(string(help), -1)
	slices.Sort(words)
	words = slices.Compact(words)
	isCommand := make([]bool, len(words))
	var asking sync.WaitGroup
	turns := make(chan struct{}, 8)
	for index, word := range words {
		asking.Go(func() {
			turns <- struct{}{}
			defer func() { <-turns }()
			isCommand[index] = exec.Command(executable, word, "--help").Run() == nil
		})
	}
	asking.Wait()
	commands := []string{}
	for index, word := range words {
		if isCommand[index] && !strings.HasPrefix(word, "help") {
			commands = append(commands, word)
		}
	}
	return commands
}
