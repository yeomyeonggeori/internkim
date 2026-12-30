package browserstation

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/url"

	"github.com/yeomyeonggeori/internkim/pkg/capabilityprotocol"
)

const onlyCarriedFilesReason = "this browser runs on the company computer and takes only the files named in attachments, each by that path or its file name"

type placedFiles struct {
	pathByName      map[string]string
	areTheOnlyFiles bool
}

func (files placedFiles) pathOf(name string) (string, error) {
	if path, isPlaced := files.pathByName[name]; isPlaced {
		return path, nil
	}
	if files.areTheOnlyFiles {
		return "", fmt.Errorf("%q was not carried here: %s", name, onlyCarriedFilesReason)
	}
	return name, nil
}

func (pool Pool) placeFiles(ctx context.Context, requester string, carried []capabilityprotocol.OpenedFile) (placedFiles, error) {
	files := placedFiles{pathByName: map[string]string{}, areTheOnlyFiles: pool.TakesOnlyCarriedFiles}
	for _, file := range carried {
		if _, isTaken := files.pathByName[file.Filename]; isTaken {
			return placedFiles{}, fmt.Errorf("nothing was run: two attachments are named %q, so a command line could mean either; carry them in separate calls", file.Filename)
		}
		path, errorValue := pool.placeFile(ctx, requester, file)
		if errorValue != nil {
			return placedFiles{}, fmt.Errorf("nothing was run: %s could not be put beside the browser: %w", file.Filename, errorValue)
		}
		files.pathByName[file.Path], files.pathByName[file.Filename] = path, path
	}
	return files, nil
}

func (pool Pool) placeFile(ctx context.Context, requester string, file capabilityprotocol.OpenedFile) (string, error) {
	request, errorValue := http.NewRequestWithContext(ctx, http.MethodGet, file.Address, nil)
	if errorValue != nil {
		return "", withoutItsSignedAddress(errorValue)
	}
	response, errorValue := http.DefaultClient.Do(request)
	if errorValue != nil {
		return "", withoutItsSignedAddress(errorValue)
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return "", fmt.Errorf("the company's store answered %s", response.Status)
	}
	return pool.Browsers.PlaceFile(requester, file.Filename, response.Body)
}

func withoutItsSignedAddress(errorValue error) error {
	var failed *url.Error
	if errors.As(errorValue, &failed) {
		return failed.Err
	}
	return errorValue
}
