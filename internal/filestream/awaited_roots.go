//go:build linux || darwin

package filestream

import (
	"os"

	"github.com/yeomyeonggeori/internkim/internal/hostbackup"
)

type awaitedRoots []hostbackup.FileRoot

func rootsNotYetMade(roots []hostbackup.FileRoot) awaitedRoots {
	awaited := awaitedRoots{}
	for _, root := range roots {
		if _, errorValue := os.Stat(root.Path); errorValue != nil {
			awaited = append(awaited, root)
		}
	}
	return awaited
}

func (awaited *awaitedRoots) takeTheMadeOnes() []hostbackup.FileRoot {
	made := []hostbackup.FileRoot{}
	stillAwaited := awaitedRoots{}
	for _, root := range *awaited {
		if _, errorValue := os.Stat(root.Path); errorValue == nil {
			made = append(made, root)
		} else {
			stillAwaited = append(stillAwaited, root)
		}
	}
	*awaited = stillAwaited
	return made
}

func (watcher *Watcher) watchTheRootsMadeSince() error {
	for _, root := range watcher.awaited.takeTheMadeOnes() {
		found, errorValue := watcher.watchTree(root, "")
		if errorValue != nil {
			return errorValue
		}
		watcher.pending = append(watcher.pending, found...)
	}
	return nil
}
