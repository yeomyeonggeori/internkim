package companyhost

import (
	"path/filepath"

	"github.com/yeomyeonggeori/internkim/internal/hostbackup"
	"github.com/yeomyeonggeori/internkim/internal/runtime/blueclaw"
)

const BarrierRole = stateRole

func JournaledFileRoots(layout blueclaw.CompanyHostLayout, barrierDirectoryName string) []hostbackup.FileRoot {
	roots := hostFileRoots(layout)
	for index, root := range roots {
		if root.Role == stateRole {
			roots[index].KeptByThisBox = []string{filepath.Base(blueclaw.CompanyHostBoxStatePath), filepath.Base(blueclaw.CompanyHostCurrentPath), barrierDirectoryName}
		}
	}
	return roots
}
