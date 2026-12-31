package wordsserver

import (
	"bufio"
	"errors"
	"fmt"
	"os"
	"strconv"
	"strings"
)

const megabytesTheModelTakes = 2500

var ErrNoRoom = errors.New("this computer has too little memory free for the model")

// proc_meminfo(5) counts MemAvailable in kB: what a new program can take
// without swapping. A Mac has no such file and is not asked.
func HasRoomAccordingTo(memoryInformationPath string) func() error {
	return func() error {
		available, isKnown := megabytesAvailable(memoryInformationPath)
		if isKnown && available < megabytesTheModelTakes {
			return fmt.Errorf("%w: %d MB of the %d MB it takes", ErrNoRoom, available, megabytesTheModelTakes)
		}
		return nil
	}
}

func megabytesAvailable(path string) (int, bool) {
	information, errorValue := os.Open(path)
	if errorValue != nil {
		return 0, false
	}
	defer information.Close()
	lines := bufio.NewScanner(information)
	for lines.Scan() {
		fields := strings.Fields(lines.Text())
		if len(fields) < 2 || fields[0] != "MemAvailable:" {
			continue
		}
		kilobytes, errorValue := strconv.Atoi(fields[1])
		return kilobytes / 1024, errorValue == nil
	}
	return 0, false
}
