package hostassets

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"hash"
	"io"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"golang.org/x/sys/unix"

	"github.com/yeomyeonggeori/internkim/internal/durablefile"
	"github.com/yeomyeonggeori/internkim/internal/runtime/blueclaw"
)

const (
	blobsDirectoryName     = "blobs"
	partialDirectoryName   = "partial"
	manifestsDirectoryName = "manifests"
	statusFileName         = "status.json"
	partialSuffix          = ".part"

	recheckInterval   = 24 * time.Hour
	firstRetryDelay   = 30 * time.Second
	longestRetryDelay = time.Hour
	progressInterval  = 2 * time.Second
	copyBufferBytes   = 1 << 20
)

type AssetState string

const (
	StatePresent  AssetState = "present"
	StateFetching AssetState = "fetching"
	StateWaiting  AssetState = "waiting"
	StateFailed   AssetState = "failed"
)

type AssetStatus struct {
	Name         string     `json:"name"`
	Purpose      string     `json:"purpose"`
	SizeBytes    int64      `json:"sizeBytes"`
	PresentBytes int64      `json:"presentBytes"`
	State        AssetState `json:"state"`
	Failure      string     `json:"failure,omitempty"`
}

type Status struct {
	UpdatedAt time.Time     `json:"updatedAt"`
	Assets    []AssetStatus `json:"assets"`
}

type manifestEntry struct {
	Name     string `json:"name"`
	SHA256   string `json:"sha256"`
	FileName string `json:"fileName"`
}

type manifest struct {
	Version string          `json:"version"`
	Assets  []manifestEntry `json:"assets"`
}

type Keeper struct {
	StorePath    string
	Version      string
	Assets       []blueclaw.HostAsset
	VersionsKept int
	HTTPClient   *http.Client
	Now          func() time.Time
	FreeBytes    func(path string) (uint64, error)
}

func ReadStatus(storePath string) (Status, error) {
	document, errorValue := os.ReadFile(filepath.Join(storePath, statusFileName))
	if errors.Is(errorValue, os.ErrNotExist) {
		return statusBeforeAnyFetch(blueclaw.HostAssets()), nil
	}
	if errorValue != nil {
		return Status{}, errorValue
	}
	status := Status{}
	if errorValue := json.Unmarshal(document, &status); errorValue != nil {
		return Status{}, fmt.Errorf("%s is not a host asset status: %w", filepath.Join(storePath, statusFileName), errorValue)
	}
	return status, nil
}

func statusBeforeAnyFetch(assets []blueclaw.HostAsset) Status {
	statuses := []AssetStatus{}
	for _, asset := range assets {
		statuses = append(statuses, AssetStatus{Name: asset.Name, Purpose: asset.Purpose, SizeBytes: asset.SizeBytes, State: StateWaiting})
	}
	return Status{Assets: statuses}
}

func (status Status) PurposeFraction(purpose string) (fraction float64, isReady bool, failure string) {
	var presentBytes, sizeBytes int64
	isReady = true
	for _, asset := range status.Assets {
		if asset.Purpose != purpose {
			continue
		}
		presentBytes += asset.PresentBytes
		sizeBytes += asset.SizeBytes
		isReady = isReady && asset.State == StatePresent
		if failure == "" && asset.State == StateFailed {
			failure = asset.Failure
		}
	}
	if sizeBytes == 0 {
		return 0, false, failure
	}
	return float64(presentBytes) / float64(sizeBytes), isReady, failure
}

func PresentBlobPath(storePath string, asset blueclaw.HostAsset) (string, bool) {
	path := BlobPath(storePath, asset)
	information, errorValue := os.Stat(path)
	if errorValue != nil || !information.Mode().IsRegular() || information.Size() != asset.SizeBytes {
		return "", false
	}
	return path, true
}

func BlobPath(storePath string, asset blueclaw.HostAsset) string {
	return filepath.Join(storePath, blobsDirectoryName, asset.SHA256, asset.FileName)
}

func partialPath(storePath string, asset blueclaw.HostAsset) string {
	return filepath.Join(storePath, partialDirectoryName, asset.SHA256+partialSuffix)
}

func (keeper Keeper) Run(ctx context.Context) error {
	retryDelay := firstRetryDelay
	for {
		isComplete, errorValue := keeper.KeepOnce(ctx)
		if errorValue != nil {
			return errorValue
		}
		wait := recheckInterval
		if !isComplete {
			wait = retryDelay
			retryDelay = min(retryDelay*2, longestRetryDelay)
		} else {
			retryDelay = firstRetryDelay
		}
		select {
		case <-ctx.Done():
			return nil
		case <-time.After(wait):
		}
	}
}

func (keeper Keeper) KeepOnce(ctx context.Context) (bool, error) {
	if errorValue := keeper.prepareDirectories(); errorValue != nil {
		return false, errorValue
	}
	if errorValue := keeper.recordManifest(); errorValue != nil {
		return false, errorValue
	}
	if errorValue := keeper.removeWhatNoKeptVersionNames(); errorValue != nil {
		return false, errorValue
	}
	statuses := keeper.statusesBeforeFetching()
	if errorValue := keeper.writeStatus(statuses); errorValue != nil {
		return false, errorValue
	}
	isComplete := true
	for index, asset := range keeper.Assets {
		if statuses[index].State == StatePresent {
			continue
		}
		if errorValue := keeper.fetchReporting(ctx, asset, &statuses[index], statuses); errorValue != nil {
			return false, errorValue
		}
		if ctx.Err() != nil {
			return false, nil
		}
		isComplete = isComplete && statuses[index].State == StatePresent
	}
	return isComplete, nil
}

func (keeper Keeper) fetchReporting(ctx context.Context, asset blueclaw.HostAsset, status *AssetStatus, statuses []AssetStatus) error {
	status.State = StateFetching
	report := func(presentBytes int64) error {
		status.PresentBytes = presentBytes
		return keeper.writeStatus(statuses)
	}
	if errorValue := report(status.PresentBytes); errorValue != nil {
		return errorValue
	}
	if fetchError := keeper.fetch(ctx, asset, report); fetchError != nil {
		log.Printf("%s was not fetched: %v", asset.Name, fetchError)
		status.State = StateFailed
		status.Failure = fetchError.Error()
		status.PresentBytes = sizeOf(partialPath(keeper.StorePath, asset))
		return keeper.writeStatus(statuses)
	}
	status.State = StatePresent
	status.PresentBytes = asset.SizeBytes
	return keeper.writeStatus(statuses)
}

func (keeper Keeper) prepareDirectories() error {
	for _, name := range []string{blobsDirectoryName, partialDirectoryName, manifestsDirectoryName} {
		if errorValue := os.MkdirAll(filepath.Join(keeper.StorePath, name), 0o755); errorValue != nil {
			return errorValue
		}
	}
	return nil
}

func (keeper Keeper) recordManifest() error {
	recorded := manifest{Version: keeper.Version, Assets: []manifestEntry{}}
	for _, asset := range keeper.Assets {
		recorded.Assets = append(recorded.Assets, manifestEntry{Name: asset.Name, SHA256: asset.SHA256, FileName: asset.FileName})
	}
	document, errorValue := json.MarshalIndent(recorded, "", "  ")
	if errorValue != nil {
		return errorValue
	}
	path := filepath.Join(keeper.StorePath, manifestsDirectoryName, keeper.Version+".json")
	if errorValue := durablefile.Write(path, append(document, '\n'), 0o644); errorValue != nil {
		return errorValue
	}
	now := keeper.now()
	return os.Chtimes(path, now, now)
}

func (keeper Keeper) removeWhatNoKeptVersionNames() error {
	keptDigests, errorValue := keeper.digestsTheKeptVersionsName()
	if errorValue != nil {
		return errorValue
	}
	if errorValue := removeEntriesNotKept(filepath.Join(keeper.StorePath, blobsDirectoryName), keptDigests, ""); errorValue != nil {
		return errorValue
	}
	return removeEntriesNotKept(filepath.Join(keeper.StorePath, partialDirectoryName), keptDigests, partialSuffix)
}

func (keeper Keeper) digestsTheKeptVersionsName() (map[string]bool, error) {
	manifestPaths, errorValue := manifestsNewestFirst(filepath.Join(keeper.StorePath, manifestsDirectoryName))
	if errorValue != nil {
		return nil, errorValue
	}
	keptDigests := map[string]bool{}
	for index, path := range manifestPaths {
		if index >= keeper.VersionsKept {
			if errorValue := os.Remove(path); errorValue != nil {
				return nil, errorValue
			}
			continue
		}
		recorded, errorValue := readManifest(path)
		if errorValue != nil {
			return nil, errorValue
		}
		for _, entry := range recorded.Assets {
			keptDigests[entry.SHA256] = true
		}
	}
	return keptDigests, nil
}

func manifestsNewestFirst(directoryPath string) ([]string, error) {
	entries, errorValue := os.ReadDir(directoryPath)
	if errorValue != nil {
		return nil, errorValue
	}
	type recordedManifest struct {
		path       string
		modifiedAt time.Time
	}
	manifests := []recordedManifest{}
	for _, entry := range entries {
		if !entry.Type().IsRegular() || filepath.Ext(entry.Name()) != ".json" {
			continue
		}
		information, errorValue := entry.Info()
		if errorValue != nil {
			return nil, errorValue
		}
		manifests = append(manifests, recordedManifest{filepath.Join(directoryPath, entry.Name()), information.ModTime()})
	}
	sort.SliceStable(manifests, func(left, right int) bool {
		return manifests[left].modifiedAt.After(manifests[right].modifiedAt)
	})
	paths := make([]string, 0, len(manifests))
	for _, recorded := range manifests {
		paths = append(paths, recorded.path)
	}
	return paths, nil
}

func readManifest(path string) (manifest, error) {
	document, errorValue := os.ReadFile(path)
	if errorValue != nil {
		return manifest{}, errorValue
	}
	recorded := manifest{}
	if errorValue := json.Unmarshal(document, &recorded); errorValue != nil {
		return manifest{}, fmt.Errorf("%s is not a host asset manifest: %w", path, errorValue)
	}
	return recorded, nil
}

func removeEntriesNotKept(directoryPath string, keptDigests map[string]bool, suffix string) error {
	entries, errorValue := os.ReadDir(directoryPath)
	if errorValue != nil {
		return errorValue
	}
	for _, entry := range entries {
		digest, hasSuffix := strings.CutSuffix(entry.Name(), suffix)
		if hasSuffix && keptDigests[digest] {
			continue
		}
		if errorValue := os.RemoveAll(filepath.Join(directoryPath, entry.Name())); errorValue != nil {
			return errorValue
		}
	}
	return nil
}

func (keeper Keeper) statusesBeforeFetching() []AssetStatus {
	statuses := []AssetStatus{}
	for _, asset := range keeper.Assets {
		status := AssetStatus{Name: asset.Name, Purpose: asset.Purpose, SizeBytes: asset.SizeBytes, State: StateWaiting}
		if _, isPresent := PresentBlobPath(keeper.StorePath, asset); isPresent {
			status.State = StatePresent
			status.PresentBytes = asset.SizeBytes
		} else {
			status.PresentBytes = sizeOf(partialPath(keeper.StorePath, asset))
		}
		statuses = append(statuses, status)
	}
	return statuses
}

func (keeper Keeper) writeStatus(statuses []AssetStatus) error {
	document, errorValue := json.MarshalIndent(Status{UpdatedAt: keeper.now().UTC().Truncate(time.Second), Assets: statuses}, "", "  ")
	if errorValue != nil {
		return errorValue
	}
	return durablefile.Write(filepath.Join(keeper.StorePath, statusFileName), append(document, '\n'), 0o644)
}

func (keeper Keeper) fetch(ctx context.Context, asset blueclaw.HostAsset, report func(int64) error) error {
	path := partialPath(keeper.StorePath, asset)
	if sizeOf(path) > asset.SizeBytes {
		if errorValue := os.Remove(path); errorValue != nil {
			return errorValue
		}
	}
	if errorValue := keeper.requireFreeSpace(asset.SizeBytes - sizeOf(path)); errorValue != nil {
		return errorValue
	}
	partial, errorValue := os.OpenFile(path, os.O_CREATE|os.O_RDWR, 0o644)
	if errorValue != nil {
		return errorValue
	}
	defer partial.Close()
	digest := sha256.New()
	heldBytes, errorValue := io.Copy(digest, partial)
	if errorValue != nil {
		return errorValue
	}
	if heldBytes < asset.SizeBytes {
		if errorValue := keeper.download(ctx, asset, partial, digest, heldBytes, report); errorValue != nil {
			return errorValue
		}
	}
	return keeper.settle(asset, partial, digest)
}

func (keeper Keeper) requireFreeSpace(neededBytes int64) error {
	freeBytes, errorValue := keeper.freeBytes(keeper.StorePath)
	if errorValue != nil {
		return errorValue
	}
	if neededBytes > 0 && freeBytes < uint64(neededBytes) {
		return fmt.Errorf("%s has %d bytes free and the download needs %d more", keeper.StorePath, freeBytes, neededBytes)
	}
	return nil
}

func (keeper Keeper) download(ctx context.Context, asset blueclaw.HostAsset, partial *os.File, digest hash.Hash, heldBytes int64, report func(int64) error) error {
	request, errorValue := http.NewRequestWithContext(ctx, http.MethodGet, asset.URL, nil)
	if errorValue != nil {
		return errorValue
	}
	if heldBytes > 0 {
		request.Header.Set("Range", fmt.Sprintf("bytes=%d-", heldBytes))
	}
	response, errorValue := keeper.httpClient().Do(request)
	if errorValue != nil {
		return errorValue
	}
	defer response.Body.Close()
	heldBytes, errorValue = continueOrRestart(response, partial, digest, heldBytes)
	if errorValue != nil {
		return fmt.Errorf("%s: %w", asset.URL, errorValue)
	}
	return copyReporting(response.Body, io.MultiWriter(partial, digest), heldBytes, report)
}

func continueOrRestart(response *http.Response, partial *os.File, digest hash.Hash, heldBytes int64) (int64, error) {
	switch response.StatusCode {
	case http.StatusPartialContent:
		if !strings.HasPrefix(response.Header.Get("Content-Range"), fmt.Sprintf("bytes %d-", heldBytes)) {
			return 0, fmt.Errorf("asked for the bytes from %d and was sent %q", heldBytes, response.Header.Get("Content-Range"))
		}
		return heldBytes, nil
	case http.StatusOK:
		if errorValue := partial.Truncate(0); errorValue != nil {
			return 0, errorValue
		}
		if _, errorValue := partial.Seek(0, io.SeekStart); errorValue != nil {
			return 0, errorValue
		}
		digest.Reset()
		return 0, nil
	}
	return 0, fmt.Errorf("answered %s", response.Status)
}

func copyReporting(source io.Reader, destination io.Writer, heldBytes int64, report func(int64) error) error {
	buffer := make([]byte, copyBufferBytes)
	lastReportedAt := time.Now()
	for {
		readCount, readError := source.Read(buffer)
		if readCount > 0 {
			if _, errorValue := destination.Write(buffer[:readCount]); errorValue != nil {
				return errorValue
			}
			heldBytes += int64(readCount)
		}
		if time.Since(lastReportedAt) >= progressInterval {
			if errorValue := report(heldBytes); errorValue != nil {
				return errorValue
			}
			lastReportedAt = time.Now()
		}
		if errors.Is(readError, io.EOF) {
			return nil
		}
		if readError != nil {
			return readError
		}
	}
}

func (keeper Keeper) settle(asset blueclaw.HostAsset, partial *os.File, digest hash.Hash) error {
	information, errorValue := partial.Stat()
	if errorValue != nil {
		return errorValue
	}
	if information.Size() < asset.SizeBytes {
		return fmt.Errorf("%s ended after %d of its %d bytes", asset.URL, information.Size(), asset.SizeBytes)
	}
	foundDigest := hex.EncodeToString(digest.Sum(nil))
	if information.Size() != asset.SizeBytes || foundDigest != asset.SHA256 {
		partial.Close()
		return errors.Join(
			fmt.Errorf("%s arrived as %d bytes with sha256 %s and is pinned as %d bytes with sha256 %s; the download is deleted",
				asset.URL, information.Size(), foundDigest, asset.SizeBytes, asset.SHA256),
			os.Remove(partialPath(keeper.StorePath, asset)))
	}
	if errorValue := partial.Sync(); errorValue != nil {
		return errorValue
	}
	return moveIntoBlobs(partialPath(keeper.StorePath, asset), BlobPath(keeper.StorePath, asset))
}

func moveIntoBlobs(partialPath string, blobPath string) error {
	if errorValue := os.MkdirAll(filepath.Dir(blobPath), 0o755); errorValue != nil {
		return errorValue
	}
	if errorValue := os.Chmod(partialPath, 0o644); errorValue != nil {
		return errorValue
	}
	return os.Rename(partialPath, blobPath)
}

func sizeOf(path string) int64 {
	information, errorValue := os.Stat(path)
	if errorValue != nil {
		return 0
	}
	return information.Size()
}

func (keeper Keeper) now() time.Time {
	if keeper.Now == nil {
		return time.Now()
	}
	return keeper.Now()
}

func (keeper Keeper) httpClient() *http.Client {
	if keeper.HTTPClient == nil {
		return http.DefaultClient
	}
	return keeper.HTTPClient
}

func (keeper Keeper) freeBytes(path string) (uint64, error) {
	if keeper.FreeBytes == nil {
		return freeBytesAt(path)
	}
	return keeper.FreeBytes(path)
}

func freeBytesAt(path string) (uint64, error) {
	filesystem := unix.Statfs_t{}
	if errorValue := unix.Statfs(path, &filesystem); errorValue != nil {
		return 0, fmt.Errorf("read how much space %s has free: %w", path, errorValue)
	}
	return filesystem.Bavail * uint64(filesystem.Bsize), nil
}
