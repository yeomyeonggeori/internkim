package browser

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestAFilePlacedBesideABrowserKeepsItsNameAndGoesWhenThatBrowserStops(t *testing.T) {
	browsers, host := newFakeDeviceBrowsers(1)
	browsers.settings.StateDirectory = t.TempDir()
	requester := "sample@example.com"
	browserFor(t, browsers, requester)

	first, firstError := browsers.PlaceFile(requester, "../photo.png", strings.NewReader("first"))
	second, secondError := browsers.PlaceFile(requester, "photo.png", strings.NewReader("second"))

	if firstError != nil || secondError != nil || first == second || filepath.Base(first) != "photo.png" || !strings.HasPrefix(first, browsers.filesDirectoryOf(memberKeyOf(requester))) {
		t.Fatalf("placed at %q and %q, %v, %v", first, second, firstError, secondError)
	}
	if content, _ := os.ReadFile(first); string(content) != "first" {
		t.Fatalf("the first file reads %q after the second was placed", content)
	}

	host.launched[0].Stop()

	waitUntil(t, func() bool {
		_, errorValue := os.Stat(first)
		return os.IsNotExist(errorValue)
	})
}

func TestAFileWithoutANameIsNotPlaced(t *testing.T) {
	browsers, _ := newFakeDeviceBrowsers(1)
	browsers.settings.StateDirectory = t.TempDir()
	if path, errorValue := browsers.PlaceFile("sample@example.com", "", strings.NewReader("x")); errorValue == nil {
		t.Fatalf("placed at %q", path)
	}
}
