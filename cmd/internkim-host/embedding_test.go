package main

import (
	"slices"
	"testing"
)

func TestTheEmbeddingServerLeavesHalfTheCoresToEverythingElse(t *testing.T) {
	serverCommand := []string{"/opt/internkim/llama.cpp/llama-server", "--embeddings"}
	for cores, threads := range map[int]string{1: "1", 2: "1", 4: "2", 6: "3", 11: "5"} {
		started := onHalfTheCores(serverCommand, cores)
		if !slices.Equal(started, append(slices.Clone(serverCommand), "--threads", threads)) {
			t.Errorf("on %d cores the embedding server starts as %q", cores, started)
		}
	}
}

func TestTheEmbeddingServerIsNotStartedWithoutItsProgram(t *testing.T) {
	if runEmbedding(nil) == nil {
		t.Fatal("embedding started with no program to run")
	}
}
