package browser

import (
	"errors"
	"fmt"
	"io"
	"log"
	"os"
	"path/filepath"
)

func (browsers *DeviceBrowsers) PlaceFile(requesterEmail string, filename string, content io.Reader) (string, error) {
	name := filepath.Base(filename)
	if name == "." || name == string(filepath.Separator) {
		return "", errors.New("a file placed beside the browser needs a name")
	}
	owner, errorValue := deviceBrowserOwnerOf(browsers.settings.UserName)
	if errorValue != nil {
		return "", errorValue
	}
	directory, errorValue := newFileDirectory(browsers.filesDirectoryOf(memberKeyOf(requesterEmail)), owner)
	if errorValue != nil {
		return "", errorValue
	}
	path := filepath.Join(directory, name)
	return path, errors.Join(writeFile(path, content), owner.own(path))
}

func (browsers *DeviceBrowsers) filesDirectoryOf(key string) string {
	return filepath.Join(browsers.memberDirectoryOf(key), "files")
}

func (browsers *DeviceBrowsers) forgetFilesOf(key string) {
	if errorValue := os.RemoveAll(browsers.filesDirectoryOf(key)); errorValue != nil {
		log.Printf("tool.browser.files_left: %v; they are removed when that browser starts again", errorValue)
	}
}

func newFileDirectory(filesDirectory string, owner *deviceBrowserOwner) (string, error) {
	if errorValue := os.MkdirAll(filesDirectory, 0o700); errorValue != nil {
		return "", fmt.Errorf("the directory for the browser's files could not be made: %w", errorValue)
	}
	directory, errorValue := os.MkdirTemp(filesDirectory, "")
	if errorValue != nil {
		return "", fmt.Errorf("the directory for the browser's file could not be made: %w", errorValue)
	}
	return directory, errors.Join(owner.own(filesDirectory), owner.own(directory))
}

func writeFile(path string, content io.Reader) error {
	file, errorValue := os.OpenFile(path, os.O_CREATE|os.O_WRONLY|os.O_EXCL, 0o600)
	if errorValue != nil {
		return errorValue
	}
	_, errorValue = io.Copy(file, content)
	return errors.Join(errorValue, file.Close())
}
