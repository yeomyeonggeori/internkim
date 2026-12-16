package browser

import (
	"bufio"
	"fmt"
	"io"
	"os"
	"slices"
	"sync"
)

type devtoolsPipe struct {
	commands io.WriteCloser
	answers  *bufio.Reader
	closer   io.Closer
	writing  sync.Mutex
}

func openDevtoolsPipe() (*devtoolsPipe, []*os.File, error) {
	browserCommands, commands, errorValue := os.Pipe()
	if errorValue != nil {
		return nil, nil, fmt.Errorf("the device browser's command pipe could not be made: %w", errorValue)
	}
	answers, browserAnswers, errorValue := os.Pipe()
	if errorValue != nil {
		closeFiles([]*os.File{browserCommands, commands})
		return nil, nil, fmt.Errorf("the device browser's answer pipe could not be made: %w", errorValue)
	}
	return newDevtoolsPipe(commands, answers), []*os.File{browserCommands, browserAnswers}, nil
}

func newDevtoolsPipe(commands io.WriteCloser, answers io.ReadCloser) *devtoolsPipe {
	return &devtoolsPipe{commands: commands, answers: bufio.NewReader(answers), closer: answers}
}

func (pipe *devtoolsPipe) write(document []byte) error {
	pipe.writing.Lock()
	defer pipe.writing.Unlock()
	_, errorValue := pipe.commands.Write(slices.Concat(document, []byte{0}))
	return errorValue
}

func (pipe *devtoolsPipe) read() ([]byte, error) {
	document, errorValue := pipe.answers.ReadBytes(0)
	if errorValue != nil {
		return nil, errorValue
	}
	return document[:len(document)-1], nil
}

func (pipe *devtoolsPipe) close() {
	_ = pipe.commands.Close()
	_ = pipe.closer.Close()
}

func closeFiles(files []*os.File) {
	for _, file := range files {
		_ = file.Close()
	}
}
