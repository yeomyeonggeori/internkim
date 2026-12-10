package blueclaw_test

import (
	"testing"

	"github.com/yeomyeonggeori/internkim/internal/runtime/blueclaw"
)

func TestEverySharedLibraryIsSuppliedByOneRow(t *testing.T) {
	rowOf := map[string]int{}
	for index, row := range blueclaw.HostSharedLibraries() {
		for _, soname := range row.Sonames {
			if earlier, isSeen := rowOf[soname]; isSeen {
				t.Errorf("%s is supplied by rows %d and %d", soname, earlier, index)
			}
			rowOf[soname] = index
		}
	}
}

func TestEverySharedLibraryRowNamesItsPackageForEveryManagerThatAsksByName(t *testing.T) {
	for _, row := range blueclaw.HostSharedLibraries() {
		if row.IsTheCLibrary {
			continue
		}
		if len(row.DebianPackages) == 0 || row.PacmanPackage == "" {
			t.Errorf("%v names Debian %v and Arch %q, and both ask for a library by its package", row.Sonames, row.DebianPackages, row.PacmanPackage)
		}
	}
}
