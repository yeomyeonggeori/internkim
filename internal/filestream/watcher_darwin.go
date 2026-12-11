//go:build darwin

package filestream

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"strings"
	"syscall"
	"time"

	"golang.org/x/sys/unix"

	"github.com/yeomyeonggeori/internkim/internal/hostbackup"
)

const (
	watchedVnodeEvents = unix.NOTE_WRITE | unix.NOTE_EXTEND | unix.NOTE_ATTRIB | unix.NOTE_DELETE |
		unix.NOTE_RENAME | unix.NOTE_LINK | unix.NOTE_REVOKE
	goneVnodeEvents  = unix.NOTE_DELETE | unix.NOTE_RENAME | unix.NOTE_REVOKE
	pollWait         = 500 * time.Millisecond
	eventBatchLength = 1024
)

type watchedEntry struct {
	root        hostbackup.FileRoot
	relative    string
	inode       uint64
	isDirectory bool
	children    map[string]uint64
}

type Watcher struct {
	queue       int
	entries     map[int]*watchedEntry
	descriptors map[string]int
	awaited     awaitedRoots
	pending     []Change
}

func NewWatcher(roots []hostbackup.FileRoot) (*Watcher, error) {
	queue, errorValue := unix.Kqueue()
	if errorValue != nil {
		return nil, fmt.Errorf("starting to watch the company's files: %w", errorValue)
	}
	unix.CloseOnExec(queue)
	watcher := &Watcher{queue: queue, entries: map[int]*watchedEntry{}, descriptors: map[string]int{}, awaited: rootsNotYetMade(roots)}
	for _, root := range roots {
		if _, errorValue := watcher.watchTree(root, ""); errorValue != nil {
			watcher.Close()
			return nil, errorValue
		}
	}
	return watcher, nil
}

func (watcher *Watcher) Close() error {
	for descriptor := range watcher.entries {
		unix.Close(descriptor)
	}
	return unix.Close(watcher.queue)
}

func keyOf(root hostbackup.FileRoot, relative string) string {
	return root.Role + "/" + relative
}

func (watcher *Watcher) watchTree(root hostbackup.FileRoot, relative string) ([]Change, error) {
	found := []Change{}
	start := filepath.Join(root.Path, filepath.FromSlash(relative))
	errorValue := filepath.WalkDir(start, func(filePath string, entry fs.DirEntry, walkError error) error {
		if errors.Is(walkError, fs.ErrNotExist) {
			return nil
		}
		if walkError != nil {
			return walkError
		}
		inside, errorValue := filepath.Rel(root.Path, filePath)
		if errorValue != nil {
			return errorValue
		}
		inside = filepath.ToSlash(inside)
		if inside == "." {
			inside = ""
		}
		if inside != "" && root.Excludes(inside) && !isBarrierPath(inside) {
			if entry.IsDir() {
				return filepath.SkipDir
			}
			return nil
		}
		if inside != "" {
			found = append(found, Change{Root: root, Relative: inside})
		}
		return watcher.watch(root, inside, filePath, entry.Type())
	})
	return found, errorValue
}

func (watcher *Watcher) watch(root hostbackup.FileRoot, relative string, filePath string, kind fs.FileMode) error {
	if !kind.IsDir() && !kind.IsRegular() {
		return nil
	}
	descriptor, inode, errorValue := watcher.openForEvents(filePath)
	if errorValue != nil || descriptor < 0 {
		return errorValue
	}
	entry := &watchedEntry{root: root, relative: relative, inode: inode, isDirectory: kind.IsDir()}
	if entry.isDirectory {
		if entry.children, errorValue = childInodes(filePath); errorValue != nil {
			unix.Close(descriptor)
			return errorValue
		}
	}
	watcher.forget(keyOf(root, relative))
	watcher.entries[descriptor] = entry
	watcher.descriptors[keyOf(root, relative)] = descriptor
	return nil
}

func (watcher *Watcher) openForEvents(filePath string) (int, uint64, error) {
	descriptor, errorValue := unix.Open(filePath, unix.O_EVTONLY|unix.O_CLOEXEC|unix.O_NOFOLLOW, 0)
	if errors.Is(errorValue, unix.ENOENT) || errors.Is(errorValue, unix.ELOOP) {
		return -1, 0, nil
	}
	if errors.Is(errorValue, unix.EMFILE) || errors.Is(errorValue, unix.ENFILE) {
		return -1, 0, fmt.Errorf("watching %s: this box may open no more files, and a Mac watches each file it keeps; raise kern.maxfilesperproc and kern.maxfiles", filePath)
	}
	if errorValue != nil {
		return -1, 0, fmt.Errorf("watching %s: %w", filePath, errorValue)
	}
	var status unix.Stat_t
	errorValue = unix.Fstat(descriptor, &status)
	if errorValue == nil {
		registration := unix.Kevent_t{}
		unix.SetKevent(&registration, descriptor, unix.EVFILT_VNODE, unix.EV_ADD|unix.EV_CLEAR|unix.EV_ENABLE)
		registration.Fflags = watchedVnodeEvents
		_, errorValue = unix.Kevent(watcher.queue, []unix.Kevent_t{registration}, nil, nil)
	}
	if errorValue != nil {
		unix.Close(descriptor)
		return -1, 0, fmt.Errorf("watching %s: %w", filePath, errorValue)
	}
	return descriptor, status.Ino, nil
}

func childInodes(directoryPath string) (map[string]uint64, error) {
	entries, errorValue := os.ReadDir(directoryPath)
	if errors.Is(errorValue, fs.ErrNotExist) {
		return map[string]uint64{}, nil
	}
	if errorValue != nil {
		return nil, fmt.Errorf("reading %s: %w", directoryPath, errorValue)
	}
	inodes := make(map[string]uint64, len(entries))
	for _, entry := range entries {
		information, errorValue := entry.Info()
		if errors.Is(errorValue, fs.ErrNotExist) {
			continue
		}
		if errorValue != nil {
			return nil, fmt.Errorf("reading %s: %w", filepath.Join(directoryPath, entry.Name()), errorValue)
		}
		if status, isUnix := information.Sys().(*syscall.Stat_t); isUnix {
			inodes[entry.Name()] = status.Ino
		}
	}
	return inodes, nil
}

func (watcher *Watcher) forget(key string) {
	for watchedKey, descriptor := range watcher.descriptors {
		if watchedKey == key || strings.HasPrefix(watchedKey, key+"/") {
			unix.Close(descriptor)
			delete(watcher.entries, descriptor)
			delete(watcher.descriptors, watchedKey)
		}
	}
}

func (watcher *Watcher) Next(ctx context.Context) ([]Change, error) {
	wait := unix.NsecToTimespec(pollWait.Nanoseconds())
	for {
		if len(watcher.pending) > 0 {
			changes := watcher.pending
			watcher.pending = nil
			return changes, nil
		}
		if errorValue := ctx.Err(); errorValue != nil {
			return nil, errorValue
		}
		if errorValue := watcher.drain(&wait); errorValue != nil {
			return nil, errorValue
		}
		if errorValue := watcher.watchTheRootsMadeSince(); errorValue != nil {
			return nil, errorValue
		}
	}
}

// A vnode's knote is activated inside the write that changed it, so a change
// made before a barrier marker is already queued when the marker's directory is.
// Reading until the queue is empty hands both over together.
func (watcher *Watcher) drain(firstWait *unix.Timespec) error {
	events := make([]unix.Kevent_t, eventBatchLength)
	noWait := unix.Timespec{}
	wait := firstWait
	for {
		count, errorValue := unix.Kevent(watcher.queue, nil, events, wait)
		if errors.Is(errorValue, unix.EINTR) {
			continue
		}
		if errorValue != nil {
			return fmt.Errorf("waiting for changes to the company's files: %w", errorValue)
		}
		if count == 0 {
			return nil
		}
		for _, event := range events[:count] {
			if errorValue := watcher.takeEvent(event); errorValue != nil {
				return errorValue
			}
		}
		wait = &noWait
	}
}

func (watcher *Watcher) takeEvent(event unix.Kevent_t) error {
	entry, isWatched := watcher.entries[int(event.Ident)]
	if !isWatched {
		return nil
	}
	if event.Fflags&goneVnodeEvents != 0 {
		watcher.forget(keyOf(entry.root, entry.relative))
		if entry.relative != "" {
			watcher.pending = append(watcher.pending, Change{Root: entry.root, Relative: entry.relative})
		}
		return nil
	}
	if !entry.isDirectory {
		watcher.pending = append(watcher.pending, Change{Root: entry.root, Relative: entry.relative})
		return nil
	}
	return watcher.rescan(entry)
}

func (watcher *Watcher) rescan(directory *watchedEntry) error {
	present, errorValue := childInodes(filepath.Join(directory.root.Path, filepath.FromSlash(directory.relative)))
	if errorValue != nil {
		return errorValue
	}
	for name, inode := range present {
		if directory.children[name] == inode {
			continue
		}
		if errorValue := watcher.takeArrival(directory, name); errorValue != nil {
			return errorValue
		}
	}
	for name := range directory.children {
		if _, isPresent := present[name]; !isPresent {
			watcher.takeRemoval(directory, name)
		}
	}
	directory.children = present
	return nil
}

func (watcher *Watcher) takeArrival(directory *watchedEntry, name string) error {
	relative := path.Join(directory.relative, name)
	if directory.root.Excludes(relative) && !isBarrierPath(relative) {
		return nil
	}
	watcher.pending = append(watcher.pending, Change{Root: directory.root, Relative: relative})
	inside, errorValue := watcher.watchTree(directory.root, relative)
	if errorValue != nil {
		return errorValue
	}
	watcher.pending = append(watcher.pending, inside...)
	return nil
}

func (watcher *Watcher) takeRemoval(directory *watchedEntry, name string) {
	relative := path.Join(directory.relative, name)
	if directory.root.Excludes(relative) && !isBarrierPath(relative) {
		return
	}
	watcher.forget(keyOf(directory.root, relative))
	watcher.pending = append(watcher.pending, Change{Root: directory.root, Relative: relative})
}

func lastChangeOf(information fs.FileInfo) time.Time {
	status, isUnix := information.Sys().(*syscall.Stat_t)
	if !isUnix {
		return information.ModTime()
	}
	changed := time.Unix(status.Ctimespec.Unix())
	if changed.After(information.ModTime()) {
		return changed
	}
	return information.ModTime()
}
