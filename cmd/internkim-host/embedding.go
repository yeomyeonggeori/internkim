package main

import (
	"errors"
	"os"
	"runtime"
	"slices"
	"strconv"
	"syscall"
)

func runEmbedding(serverCommand []string) error {
	if len(serverCommand) == 0 {
		return errors.New("embedding takes the llama-server program to start, then its arguments")
	}
	command := onHalfTheCores(serverCommand, runtime.NumCPU())
	return syscall.Exec(command[0], command, os.Environ())
}

// llama.cpp's threads meet at a barrier after every step and spin there
// without giving up their core (ggml_barrier in ggml-cpu.c, b11476).
func onHalfTheCores(serverCommand []string, cores int) []string {
	return append(slices.Clone(serverCommand), "--threads", strconv.Itoa(max(1, cores/2)))
}
