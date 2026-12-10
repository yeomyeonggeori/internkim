package blueclaw_test

import (
	"slices"
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/runtime/blueclaw"
)

func TestEveryProgramTheLinuxHostExecutesIsAskedForOfEveryManager(t *testing.T) {
	for _, program := range blueclaw.HostProgramsTheLinuxHostExecutes() {
		rows := rowsRunning(program)
		if len(rows) == 0 {
			t.Errorf("the host starts %s and no row of the dependency table says which package brings it", program)
		}
		for _, row := range rows {
			for _, manager := range blueclaw.PackageManagers() {
				if row.IsNamedIn(manager) || row.WhatBringsItInstead[manager] != "" {
					continue
				}
				t.Errorf("%s is run by the host and %s neither names a package for it nor says what brings it", program, manager)
			}
		}
	}
}

func rowsRunning(program string) []blueclaw.HostDependency {
	rows := []blueclaw.HostDependency{}
	for _, dependency := range blueclaw.HostDependencies() {
		if slices.Contains(dependency.ProgramsTheHostRuns, program) || slices.Contains(dependency.ProgramsOnlyALinuxHostRuns, program) {
			rows = append(rows, dependency)
		}
	}
	return rows
}
