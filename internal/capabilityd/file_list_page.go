package capabilityd

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"errors"
	"sort"
	"strings"
)

const fileListDefaultLimit = 50

type fileListInput struct {
	FolderPath string `json:"folderPath"`
	Limit      int    `json:"limit"`
	Cursor     string `json:"cursor"`
}

type fileListPosition struct {
	Name     string `json:"name"`
	IsFolder bool   `json:"isFolder"`
}

type fileListResult struct {
	FolderPath string       `json:"folderPath"`
	Files      []listedFile `json:"files"`
	TotalCount int          `json:"totalCount"`
	NextCursor string       `json:"nextCursor,omitempty"`
}

func decodeFileListInput(document json.RawMessage) (fileListInput, *listedFile, error) {
	input := fileListInput{}
	if len(bytes.TrimSpace(document)) > 0 {
		if errorValue := json.Unmarshal(document, &input); errorValue != nil {
			return input, nil, errorValue
		}
	}
	if input.Limit == 0 {
		input.Limit = fileListDefaultLimit
	}
	if strings.TrimSpace(input.Cursor) == "" {
		return input, nil, nil
	}
	after, errorValue := decodeFileListCursor(input.Cursor)
	return input, after, errorValue
}

func pageOfFiles(folderPath string, files []listedFile, after *listedFile, limit int) fileListResult {
	sort.Slice(files, func(left, right int) bool {
		return files[left].isBefore(files[right])
	})
	remaining := files
	if after != nil {
		start := sort.Search(len(files), func(index int) bool {
			return after.isBefore(files[index])
		})
		remaining = files[start:]
	}
	result := fileListResult{FolderPath: folderPath, Files: remaining, TotalCount: len(files)}
	if len(remaining) > limit {
		result.Files = remaining[:limit]
		result.NextCursor = encodeFileListCursor(remaining[limit-1])
	}
	return result
}

func (file listedFile) isBefore(other listedFile) bool {
	if file.IsFolder != other.IsFolder {
		return file.IsFolder
	}
	if name, otherName := strings.ToLower(file.Name), strings.ToLower(other.Name); name != otherName {
		return name < otherName
	}
	return file.Name < other.Name
}

func encodeFileListCursor(file listedFile) string {
	document, _ := json.Marshal(fileListPosition{Name: file.Name, IsFolder: file.IsFolder})
	return base64.RawURLEncoding.EncodeToString(document)
}

func decodeFileListCursor(cursor string) (*listedFile, error) {
	malformed := errors.New("cursor is not one a file_list result gave; omit it to start from the first file")
	document, errorValue := base64.RawURLEncoding.DecodeString(strings.TrimSpace(cursor))
	if errorValue != nil {
		return nil, malformed
	}
	var position fileListPosition
	if json.Unmarshal(document, &position) != nil || position.Name == "" {
		return nil, malformed
	}
	return &listedFile{Name: position.Name, IsFolder: position.IsFolder}, nil
}
