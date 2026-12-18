package hostassets

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/runtime/blueclaw"
)

type servedFile struct {
	mutex          sync.Mutex
	content        []byte
	ignoresRanges  bool
	rangesAskedFor []string
}

func (served *servedFile) ServeHTTP(writer http.ResponseWriter, request *http.Request) {
	served.mutex.Lock()
	served.rangesAskedFor = append(served.rangesAskedFor, request.Header.Get("Range"))
	served.mutex.Unlock()
	if served.ignoresRanges {
		request.Header.Del("Range")
	}
	http.ServeContent(writer, request, "model.gguf", time.Time{}, bytes.NewReader(served.content))
}

func assetServedBy(t *testing.T, name string, content []byte) (blueclaw.HostAsset, *servedFile) {
	t.Helper()
	served := &servedFile{content: content}
	server := httptest.NewServer(served)
	t.Cleanup(server.Close)
	digest := sha256.Sum256(content)
	return blueclaw.HostAsset{
		Name:      name,
		Purpose:   blueclaw.HostAssetPurposeSpeech,
		FileName:  name + ".gguf",
		URL:       server.URL + "/" + name + ".gguf",
		SHA256:    hex.EncodeToString(digest[:]),
		SizeBytes: int64(len(content)),
	}, served
}

func keeperFor(storePath string, version string, assets ...blueclaw.HostAsset) Keeper {
	return Keeper{
		StorePath:    storePath,
		Version:      version,
		Assets:       assets,
		VersionsKept: blueclaw.HostVersionsKept,
		FreeBytes:    func(string) (uint64, error) { return 1 << 40, nil },
	}
}

func modelBytes(size int) []byte {
	return bytes.Repeat([]byte("speech model "), size/13+1)[:size]
}

func keepOnce(t *testing.T, keeper Keeper) bool {
	t.Helper()
	isComplete, errorValue := keeper.KeepOnce(context.Background())
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	return isComplete
}

func TestAFetchedAssetIsPresentAtItsBlobPathAndSaidToBe(t *testing.T) {
	content := modelBytes(100000)
	asset, _ := assetServedBy(t, "voice", content)
	storePath := t.TempDir()

	if !keepOnce(t, keeperFor(storePath, "v0.0.1", asset)) {
		t.Fatal("the one asset was served whole and the store does not call itself complete")
	}

	path, isPresent := PresentBlobPath(storePath, asset)
	if !isPresent || path != filepath.Join(storePath, "blobs", asset.SHA256, asset.FileName) {
		t.Fatalf("the asset is not present at its blob path: %q, %v", path, isPresent)
	}
	stored, _ := os.ReadFile(path)
	if !bytes.Equal(stored, content) {
		t.Fatal("the blob holds other bytes than were served")
	}
	status, errorValue := ReadStatus(storePath)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	if len(status.Assets) != 1 || status.Assets[0].State != StatePresent || status.Assets[0].PresentBytes != asset.SizeBytes {
		t.Fatalf("the status says %+v", status)
	}
}

func TestADownloadResumesFromThePartialFileItAlreadyHolds(t *testing.T) {
	content := modelBytes(100000)
	asset, served := assetServedBy(t, "voice", content)
	storePath := t.TempDir()
	writePartial(t, storePath, asset, content[:40000])

	keepOnce(t, keeperFor(storePath, "v0.0.1", asset))

	if len(served.rangesAskedFor) != 1 || served.rangesAskedFor[0] != "bytes=40000-" {
		t.Fatalf("the server was asked for %q, not the bytes after the 40000 held", served.rangesAskedFor)
	}
	if _, isPresent := PresentBlobPath(storePath, asset); !isPresent {
		t.Fatal("the resumed download did not become a present blob")
	}
}

func TestAServerThatIgnoresTheRangeRestartsTheDownload(t *testing.T) {
	content := modelBytes(100000)
	asset, served := assetServedBy(t, "voice", content)
	served.ignoresRanges = true
	storePath := t.TempDir()
	writePartial(t, storePath, asset, content[:40000])

	keepOnce(t, keeperFor(storePath, "v0.0.1", asset))

	path, isPresent := PresentBlobPath(storePath, asset)
	stored, _ := os.ReadFile(path)
	if !isPresent || !bytes.Equal(stored, content) {
		t.Fatal("a whole answer to a range request was appended to the bytes already held")
	}
}

func TestADownloadWhoseDigestDiffersIsDeletedAndReportedFailed(t *testing.T) {
	asset, _ := assetServedBy(t, "voice", modelBytes(100000))
	asset.SHA256 = strings.Repeat("0", 64)
	storePath := t.TempDir()

	if keepOnce(t, keeperFor(storePath, "v0.0.1", asset)) {
		t.Fatal("an asset whose digest differs was counted present")
	}

	if _, isPresent := PresentBlobPath(storePath, asset); isPresent {
		t.Fatal("an unverified download reached the blobs")
	}
	if _, errorValue := os.Stat(partialPath(storePath, asset)); !os.IsNotExist(errorValue) {
		t.Fatalf("the download that failed its digest was kept: %v", errorValue)
	}
	status, _ := ReadStatus(storePath)
	if status.Assets[0].State != StateFailed || !strings.Contains(status.Assets[0].Failure, "sha256") {
		t.Fatalf("the status says %+v", status.Assets[0])
	}
}

func TestADownloadThatDoesNotFitIsNotStarted(t *testing.T) {
	asset, served := assetServedBy(t, "voice", modelBytes(100000))
	keeper := keeperFor(t.TempDir(), "v0.0.1", asset)
	keeper.FreeBytes = func(string) (uint64, error) { return 1000, nil }

	keepOnce(t, keeper)

	status, _ := ReadStatus(keeper.StorePath)
	if len(served.rangesAskedFor) != 0 || status.Assets[0].State != StateFailed || !strings.Contains(status.Assets[0].Failure, "free") {
		t.Fatalf("a download larger than the free space was asked for %d times, status %+v", len(served.rangesAskedFor), status.Assets[0])
	}
}

func TestTheStoreKeepsWhatTheMostRecentlyRecordedVersionsName(t *testing.T) {
	storePath := t.TempDir()
	assets := []blueclaw.HostAsset{}
	for _, name := range []string{"first", "second", "third", "fourth"} {
		asset, _ := assetServedBy(t, name, append(modelBytes(1000), name...))
		assets = append(assets, asset)
	}
	start := time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC)
	recordVersion := func(version string, asset blueclaw.HostAsset, day int) {
		keeper := keeperFor(storePath, version, asset)
		keeper.Now = func() time.Time { return start.AddDate(0, 0, day) }
		keepOnce(t, keeper)
	}
	recordVersion("v0.0.1", assets[0], 0)
	recordVersion("v0.0.2", assets[1], 1)
	recordVersion("v0.0.4", assets[3], 2)
	recordVersion("v0.0.3", assets[2], 3)

	if _, isPresent := PresentBlobPath(storePath, assets[0]); isPresent {
		t.Fatal("the asset only the oldest of four versions names was kept")
	}
	for _, asset := range assets[1:] {
		if _, isPresent := PresentBlobPath(storePath, asset); !isPresent {
			t.Fatalf("%s, named by one of the three versions recorded last, was removed; a rollback keeps the newer version's files", asset.Name)
		}
	}
}

func TestStatusIsWrittenInTheShapeItsReadersExpect(t *testing.T) {
	asset, _ := assetServedBy(t, "voice", modelBytes(1000))
	keeper := keeperFor(t.TempDir(), "v0.0.1", asset)
	keeper.Now = func() time.Time { return time.Date(2026, 12, 17, 9, 30, 15, 123, time.UTC) }

	keepOnce(t, keeper)

	document, _ := os.ReadFile(filepath.Join(keeper.StorePath, "status.json"))
	written := map[string]any{}
	if errorValue := json.Unmarshal(document, &written); errorValue != nil {
		t.Fatal(errorValue)
	}
	if written["updatedAt"] != "2026-12-17T09:30:15Z" {
		t.Fatalf("updatedAt is %v", written["updatedAt"])
	}
	assets, _ := written["assets"].([]any)
	entry, _ := assets[0].(map[string]any)
	for _, key := range []string{"name", "purpose", "sizeBytes", "presentBytes", "state"} {
		if _, isWritten := entry[key]; !isWritten {
			t.Fatalf("an asset's status carries no %s: %s", key, document)
		}
	}
	if _, isWritten := entry["failure"]; isWritten {
		t.Fatalf("a present asset carries a failure: %s", document)
	}
}

func TestAStoreWithNoStatusYetReadsAsEveryAssetWaiting(t *testing.T) {
	status, errorValue := ReadStatus(t.TempDir())
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	if len(status.Assets) != len(blueclaw.HostAssets()) {
		t.Fatalf("the status names %d assets and the table %d", len(status.Assets), len(blueclaw.HostAssets()))
	}
	for _, asset := range status.Assets {
		if asset.State != StateWaiting || asset.PresentBytes != 0 {
			t.Fatalf("%+v", asset)
		}
	}
}

func TestAPurposeIsReadyOnlyWhenEveryAssetOfItIsPresent(t *testing.T) {
	status := Status{Assets: []AssetStatus{
		{Purpose: "speech", SizeBytes: 300, PresentBytes: 300, State: StatePresent},
		{Purpose: "speech", SizeBytes: 100, PresentBytes: 0, State: StateFailed, Failure: "answered 404"},
		{Purpose: "other", SizeBytes: 1000, PresentBytes: 0, State: StateWaiting},
	}}

	fraction, isReady, failure := status.PurposeFraction("speech")

	if fraction != 0.75 || isReady || failure != "answered 404" {
		t.Fatalf("speech is %v present, ready %v, failure %q", fraction, isReady, failure)
	}
}

func writePartial(t *testing.T, storePath string, asset blueclaw.HostAsset, held []byte) {
	t.Helper()
	path := partialPath(storePath, asset)
	if errorValue := os.MkdirAll(filepath.Dir(path), 0o755); errorValue != nil {
		t.Fatal(errorValue)
	}
	if errorValue := os.WriteFile(path, held, 0o644); errorValue != nil {
		t.Fatal(errorValue)
	}
}
