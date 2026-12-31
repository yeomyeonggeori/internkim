package hostbackup

import (
	"archive/tar"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"os/user"
	"path/filepath"
	"strconv"
)

type Ownership struct {
	Path      string
	UserName  string
	GroupName string
	Mode      fs.FileMode
	IsLink    bool
}

type ExtractionReport struct {
	Files       int
	Bytes       int64
	Unresolved  []Ownership
	LogsLeftOut []string
	Removed     []string
}

type extraction struct {
	roots    map[string]FileRoot
	verified map[string]bool
	written  map[string]bool
	accounts *Accounts
	report   ExtractionReport
}

func ExtractFiles(input io.Reader, roots []FileRoot) (ExtractionReport, error) {
	resolved, errorValue := resolveRoots(roots)
	if errorValue != nil {
		return ExtractionReport{}, errorValue
	}
	extracting := &extraction{roots: resolved, verified: map[string]bool{}, written: map[string]bool{}, accounts: NewAccounts()}
	reader := tar.NewReader(input)
	for {
		header, errorValue := reader.Next()
		if errors.Is(errorValue, io.EOF) {
			return extracting.report, nil
		}
		if errorValue != nil {
			return ExtractionReport{}, fmt.Errorf("reading %s: %w", FilesMemberName, errorValue)
		}
		if errorValue := extracting.extract(header, reader); errorValue != nil {
			return ExtractionReport{}, fmt.Errorf("restoring %s: %w", header.Name, errorValue)
		}
	}
}

func resolveRoots(roots []FileRoot) (map[string]FileRoot, error) {
	resolved := map[string]FileRoot{}
	for _, root := range roots {
		if errorValue := os.MkdirAll(root.Path, 0o700); errorValue != nil {
			return nil, errorValue
		}
		path, errorValue := filepath.EvalSymlinks(root.Path)
		if errorValue != nil {
			return nil, errorValue
		}
		root.Path = path
		resolved[root.Role] = root
	}
	return resolved, nil
}

func (extracting *extraction) destinationOf(archivedName string) (string, bool, error) {
	role, relative, errorValue := splitArchivedName(archivedName)
	if errorValue != nil {
		return "", false, errorValue
	}
	root, isKnown := extracting.roots[role]
	if !isKnown {
		return "", false, fmt.Errorf("it belongs to %q, which is not a root this backup lists", role)
	}
	if relative == "." {
		return root.Path, true, nil
	}
	if root.Excludes(relative) {
		return "", false, nil
	}
	destination := filepath.Join(root.Path, filepath.FromSlash(relative))
	if errorValue := extracting.refuseLinkedAncestors(root.Path, filepath.Dir(destination)); errorValue != nil {
		return "", false, errorValue
	}
	return destination, true, nil
}

func (extracting *extraction) refuseLinkedAncestors(root string, directory string) error {
	if directory == root || extracting.verified[directory] {
		return nil
	}
	if errorValue := extracting.refuseLinkedAncestors(root, filepath.Dir(directory)); errorValue != nil {
		return errorValue
	}
	information, errorValue := os.Lstat(directory)
	if errors.Is(errorValue, fs.ErrNotExist) {
		return os.Mkdir(directory, 0o700)
	}
	if errorValue != nil {
		return errorValue
	}
	if !information.IsDir() {
		return fmt.Errorf("%s is not a directory, and something in the backup would be written through it", directory)
	}
	extracting.verified[directory] = true
	return nil
}

func (extracting *extraction) extract(header *tar.Header, reader io.Reader) error {
	destination, isRestored, errorValue := extracting.destinationOf(header.Name)
	if errorValue != nil || !isRestored {
		return errorValue
	}
	switch header.Typeflag {
	case tar.TypeDir:
		return extracting.extractDirectory(destination, header)
	case tar.TypeSymlink:
		return extracting.extractSymlink(destination, header)
	case tar.TypeLink:
		return extracting.extractHardLink(destination, header)
	case tar.TypeReg:
		return extracting.extractFile(destination, header, reader)
	}
	return fmt.Errorf("it is a tar entry of type %q, which a backup never holds", header.Typeflag)
}

func (extracting *extraction) extractDirectory(destination string, header *tar.Header) error {
	if information, errorValue := os.Lstat(destination); errorValue != nil || !information.IsDir() {
		if errorValue := extracting.makeWayFor(destination); errorValue != nil {
			return errorValue
		}
		if errorValue := os.Mkdir(destination, 0o700); errorValue != nil {
			return errorValue
		}
	}
	extracting.verified[destination] = true
	return extracting.own(destination, header, false)
}

func (extracting *extraction) extractSymlink(destination string, header *tar.Header) error {
	if errorValue := extracting.makeWayFor(destination); errorValue != nil {
		return errorValue
	}
	if errorValue := os.Symlink(header.Linkname, destination); errorValue != nil {
		return errorValue
	}
	return extracting.own(destination, header, true)
}

func (extracting *extraction) extractHardLink(destination string, header *tar.Header) error {
	target, isRestored, errorValue := extracting.destinationOf(header.Linkname)
	if errorValue != nil {
		return errorValue
	}
	if !isRestored {
		return fmt.Errorf("it is a hard link to %s, which its root excludes", header.Linkname)
	}
	if errorValue := extracting.makeWayFor(destination); errorValue != nil {
		return errorValue
	}
	return os.Link(target, destination)
}

func (extracting *extraction) extractFile(destination string, header *tar.Header, reader io.Reader) error {
	if databasePath, isPart := DatabaseItIsPartOf(destination); isPart && !extracting.written[databasePath] {
		extracting.report.LogsLeftOut = append(extracting.report.LogsLeftOut, destination)
		return nil
	}
	if errorValue := extracting.makeWayFor(destination); errorValue != nil {
		return errorValue
	}
	file, errorValue := os.OpenFile(destination, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
	if errorValue != nil {
		return errorValue
	}
	copied, copyError := io.Copy(file, reader)
	closeError := file.Close()
	if copyError != nil {
		return copyError
	}
	if closeError != nil {
		return closeError
	}
	extracting.report.Files++
	extracting.report.Bytes += copied
	if errorValue := extracting.own(destination, header, false); errorValue != nil {
		return errorValue
	}
	if errorValue := os.Chtimes(destination, header.ModTime, header.ModTime); errorValue != nil {
		return errorValue
	}
	extracting.written[destination] = true
	return extracting.removeTheLogsOfAReplacedDatabase(destination)
}

func (extracting *extraction) removeTheLogsOfAReplacedDatabase(destination string) error {
	isDatabase, errorValue := isSQLiteDatabase(destination)
	if errorValue != nil || !isDatabase {
		return errorValue
	}
	for _, suffix := range sqliteCompanionSuffixes {
		errorValue := os.Remove(destination + suffix)
		if errors.Is(errorValue, fs.ErrNotExist) {
			continue
		}
		if errorValue != nil {
			return errorValue
		}
		extracting.report.Removed = append(extracting.report.Removed, destination+suffix)
	}
	return nil
}

func (extracting *extraction) makeWayFor(destination string) error {
	information, errorValue := os.Lstat(destination)
	if errors.Is(errorValue, fs.ErrNotExist) {
		return nil
	}
	if errorValue != nil {
		return errorValue
	}
	if !information.IsDir() {
		return os.Remove(destination)
	}
	if extracting.isARoot(destination) {
		return fmt.Errorf("%s is one of the places being restored, and the backup holds a file under its name", destination)
	}
	extracting.report.Removed = append(extracting.report.Removed, destination)
	return os.RemoveAll(destination)
}

func (extracting *extraction) isARoot(destination string) bool {
	for _, root := range extracting.roots {
		if root.Path == destination {
			return true
		}
	}
	return false
}

func (extracting *extraction) own(destination string, header *tar.Header, isLink bool) error {
	ownership := Ownership{
		Path:      destination,
		UserName:  header.Uname,
		GroupName: header.Gname,
		Mode:      header.FileInfo().Mode(),
		IsLink:    isLink,
	}
	isResolved, errorValue := ApplyOwnership(ownership, extracting.accounts)
	if errorValue != nil {
		return errorValue
	}
	if !isResolved {
		extracting.report.Unresolved = append(extracting.report.Unresolved, ownership)
	}
	return nil
}

func ApplyOwnership(ownership Ownership, accounts *Accounts) (bool, error) {
	userID, isUserKnown := accounts.userID(ownership.UserName)
	groupID, isGroupKnown := accounts.groupID(ownership.GroupName)
	if !isUserKnown {
		userID = unchangedOwner
	}
	if !isGroupKnown {
		groupID = unchangedOwner
	}
	if errorValue := os.Lchown(ownership.Path, userID, groupID); errorValue != nil {
		return false, errorValue
	}
	if ownership.IsLink {
		return isUserKnown && isGroupKnown, nil
	}
	if errorValue := os.Chmod(ownership.Path, ownership.Mode.Perm()|ownership.Mode&(fs.ModeSetuid|fs.ModeSetgid|fs.ModeSticky)); errorValue != nil {
		return false, errorValue
	}
	return isUserKnown && isGroupKnown, nil
}

const unchangedOwner = -1

type Accounts struct {
	users  map[string]int
	groups map[string]int
}

func NewAccounts() *Accounts {
	return &Accounts{users: map[string]int{}, groups: map[string]int{}}
}

func (accounts *Accounts) userID(name string) (int, bool) {
	if identifier, isCached := accounts.users[name]; isCached {
		return identifier, true
	}
	account, errorValue := user.Lookup(name)
	if errorValue != nil {
		return 0, false
	}
	identifier, errorValue := strconv.Atoi(account.Uid)
	if errorValue != nil {
		return 0, false
	}
	accounts.users[name] = identifier
	return identifier, true
}

func (accounts *Accounts) groupID(name string) (int, bool) {
	if identifier, isCached := accounts.groups[name]; isCached {
		return identifier, true
	}
	group, errorValue := user.LookupGroup(name)
	if errorValue != nil {
		return 0, false
	}
	identifier, errorValue := strconv.Atoi(group.Gid)
	if errorValue != nil {
		return 0, false
	}
	accounts.groups[name] = identifier
	return identifier, true
}
