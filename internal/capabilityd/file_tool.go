package capabilityd

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"path"
	"strings"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

const (
	fileListToolName     = "file_list"
	fileDownloadToolName = "file_download"
	fileAddToolName      = "file_add"

	relayFileDownloadPath  = "/files/download"
	relayFileWorkspacePath = "/files/workspace"

	fileUnavailableErrorCode = "file_unavailable"
	fileFailureStage         = "file"
)

type listedFile struct {
	Name       string `json:"name"`
	Path       string `json:"path"`
	IsFolder   bool   `json:"isFolder"`
	SizeBytes  int64  `json:"sizeBytes"`
	EntryCount *int   `json:"entryCount,omitempty"`
	ModifiedAt string `json:"modifiedAt"`
}

type downloadableFile struct {
	FileName    string `json:"fileName"`
	IsReady     bool   `json:"isReady"`
	DownloadURL string `json:"downloadURL,omitempty"`
	SizeBytes   int64  `json:"sizeBytes"`
	CopiedBytes int64  `json:"copiedBytes,omitempty"`
}

type addedFile struct {
	IsAdded     bool   `json:"isAdded"`
	Path        string `json:"path,omitempty"`
	SizeBytes   int64  `json:"sizeBytes"`
	CopiedBytes int64  `json:"copiedBytes,omitempty"`
}

type relayTransfer struct {
	State       string `json:"state"`
	CopiedBytes int64  `json:"copiedBytes"`
	TotalBytes  int64  `json:"totalBytes"`
	Address     string `json:"address"`
	SizeBytes   int64  `json:"sizeBytes"`
	File        struct {
		Path      string `json:"path"`
		SizeBytes int64  `json:"sizeBytes"`
	} `json:"file"`
}

func (transfer relayTransfer) isReady() bool {
	return transfer.State == "ready"
}

func (service Service) invokeFileListTool(ctx context.Context, request capabilities.ToolInvokeRequest) (capabilities.ToolInvokeResponse, error) {
	input, after, errorValue := decodeFileListInput(request.Input)
	if errorValue != nil {
		return fileToolInputRefused(request.ToolName, errorValue), nil
	}
	folderPath, errorValue := service.folderOrHome(ctx, request.Context.RequesterEmail, input.FolderPath)
	if errorValue != nil {
		return fileToolRefused(request.ToolName, errorValue), nil
	}
	files, errorValue := service.filesInFolder(ctx, request.Context.RequesterEmail, folderPath)
	if errorValue != nil {
		return fileToolRefused(request.ToolName, errorValue), nil
	}
	return platformToolSuccessResponse(request.ToolName, "ok", pageOfFiles(folderPath, files, after, input.Limit))
}

func (service Service) invokeFileDownloadTool(ctx context.Context, request capabilities.ToolInvokeRequest) (capabilities.ToolInvokeResponse, error) {
	var input struct {
		Path string `json:"path"`
	}
	if errorValue := json.Unmarshal(request.Input, &input); errorValue != nil {
		return fileToolInputRefused(request.ToolName, errorValue), nil
	}
	filePath := strings.TrimSpace(input.Path)
	return service.downloadThroughTheRelay(ctx, request, relayFileDownloadPath, path.Base(filePath), map[string]string{"path": filePath})
}

func (service Service) invokeFileAddTool(ctx context.Context, request capabilities.ToolInvokeRequest) (capabilities.ToolInvokeResponse, error) {
	var input struct {
		Attachments []string `json:"attachments"`
		FolderPath  string   `json:"folderPath"`
	}
	if errorValue := json.Unmarshal(request.Input, &input); errorValue != nil || len(input.Attachments) != 1 {
		return fileToolInputRefused(request.ToolName, errors.New("name exactly one file in attachments")), nil
	}
	folderPath, errorValue := service.folderOrHome(ctx, request.Context.RequesterEmail, input.FolderPath)
	if errorValue != nil {
		return fileToolRefused(request.ToolName, errorValue), nil
	}
	transfer, errorValue := service.transferThroughTheRelay(ctx, request.Context.RequesterEmail, relayFileWorkspacePath, map[string]string{"path": strings.TrimSpace(input.Attachments[0]), "directoryPath": folderPath})
	if errorValue != nil {
		return fileToolRefused(request.ToolName, errorValue), nil
	}
	if !transfer.isReady() {
		return platformToolSuccessResponse(request.ToolName, "ok", addedFile{SizeBytes: transfer.TotalBytes, CopiedBytes: transfer.CopiedBytes})
	}
	return platformToolSuccessResponse(request.ToolName, "ok", addedFile{IsAdded: true, Path: transfer.File.Path, SizeBytes: transfer.File.SizeBytes})
}

func (service Service) downloadThroughTheRelay(ctx context.Context, request capabilities.ToolInvokeRequest, relayPath string, fileName string, asked map[string]string) (capabilities.ToolInvokeResponse, error) {
	file, errorValue := service.downloadableThroughTheRelay(ctx, request.Context.RequesterEmail, relayPath, fileName, asked)
	if errorValue != nil {
		return fileToolRefused(request.ToolName, errorValue), nil
	}
	return platformToolSuccessResponse(request.ToolName, "ok", file)
}

func (service Service) downloadableThroughTheRelay(ctx context.Context, requesterEmail string, relayPath string, fileName string, asked map[string]string) (downloadableFile, error) {
	transfer, errorValue := service.transferThroughTheRelay(ctx, requesterEmail, relayPath, asked)
	if errorValue != nil {
		return downloadableFile{}, errorValue
	}
	if !transfer.isReady() {
		return downloadableFile{FileName: fileName, SizeBytes: transfer.TotalBytes, CopiedBytes: transfer.CopiedBytes}, nil
	}
	return downloadableFile{FileName: fileName, IsReady: true, DownloadURL: transfer.Address, SizeBytes: transfer.SizeBytes}, nil
}

func (service Service) transferThroughTheRelay(ctx context.Context, requesterEmail string, relayPath string, asked map[string]string) (relayTransfer, error) {
	asked["requester"] = strings.ToLower(strings.TrimSpace(requesterEmail))
	var answered struct {
		Transfer relayTransfer `json:"transfer"`
	}
	errorValue := service.askTheRelayForAFile(ctx, relayPath, firstNonEmpty(asked["filename"], asked["path"]), asked, &answered)
	return answered.Transfer, errorValue
}

func (service Service) folderOrHome(ctx context.Context, requesterEmail string, folderPath string) (string, error) {
	if named := strings.TrimRight(strings.TrimSpace(folderPath), "/"); named != "" {
		return named, nil
	}
	var answered struct {
		Roots []struct {
			AgentPath string `json:"agentPath"`
			Kind      string `json:"kind"`
		} `json:"roots"`
	}
	if errorValue := service.readTheWorkspace(ctx, requesterEmail, "/files/api/roots", "", &answered); errorValue != nil {
		return "", errorValue
	}
	for _, root := range answered.Roots {
		if root.Kind == "personal" {
			return root.AgentPath, nil
		}
	}
	return "", errors.New("the requester has no home folder in the workspace")
}

func (service Service) filesInFolder(ctx context.Context, requesterEmail string, folderPath string) ([]listedFile, error) {
	var answered struct {
		Entries []struct {
			Name        string `json:"name"`
			AgentPath   string `json:"agentPath"`
			IsDirectory bool   `json:"isDirectory"`
			Size        int64  `json:"size"`
			EntryCount  *int   `json:"entryCount"`
			ModifiedAt  string `json:"modifiedAt"`
		} `json:"entries"`
	}
	if errorValue := service.readTheWorkspace(ctx, requesterEmail, "/files/api/list", folderPath, &answered); errorValue != nil {
		return nil, errorValue
	}
	files := make([]listedFile, 0, len(answered.Entries))
	for _, entry := range answered.Entries {
		files = append(files, listedFile{
			Name:       entry.Name,
			Path:       entry.AgentPath,
			IsFolder:   entry.IsDirectory,
			SizeBytes:  entry.Size,
			EntryCount: entry.EntryCount,
			ModifiedAt: entry.ModifiedAt,
		})
	}
	return files, nil
}

func (service Service) readTheWorkspace(ctx context.Context, requesterEmail string, admindPath string, folderPath string, answer any) error {
	address := admindRequesterURL(admindPath)
	if folderPath != "" {
		address += "?path=" + url.QueryEscape(folderPath)
	}
	httpRequest, errorValue := http.NewRequestWithContext(ctx, http.MethodGet, address, nil)
	if errorValue != nil {
		return errorValue
	}
	response, errorValue := service.askAdmindAsTheRequester(httpRequest, requesterEmail)
	if errorValue != nil {
		return fmt.Errorf("the workspace did not answer: %w", errorValue)
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return workspaceRefusalOf(folderPath, response)
	}
	return json.NewDecoder(response.Body).Decode(answer)
}

func workspaceRefusalOf(folderPath string, response *http.Response) error {
	said, _ := io.ReadAll(io.LimitReader(response.Body, 4096))
	reason := firstNonEmpty(string(said), response.Status)
	switch response.StatusCode {
	case http.StatusForbidden:
		return fileRefusal{Kind: "not_allowed", Reason: reason, Path: folderPath}
	case http.StatusBadRequest:
		return fileRefusal{Kind: "invalid_input", Reason: reason, Path: folderPath}
	default:
		return fileRefusal{Kind: fileUnavailableErrorCode, Reason: reason, Path: folderPath}
	}
}

func fileToolInputRefused(toolName string, errorValue error) capabilities.ToolInvokeResponse {
	return platformToolErrorResponse(toolName, platformToolStaticFailure("invalid_input", "input_decode", errorValue.Error()))
}

func fileToolRefused(toolName string, errorValue error) capabilities.ToolInvokeResponse {
	errorCode := fileUnavailableErrorCode
	var refusal fileRefusal
	if errors.As(errorValue, &refusal) {
		errorCode = firstNonEmpty(refusal.Kind, errorCode)
	}
	return platformToolErrorResponse(toolName, platformToolStaticFailure(errorCode, fileFailureStage, errorValue.Error()))
}
