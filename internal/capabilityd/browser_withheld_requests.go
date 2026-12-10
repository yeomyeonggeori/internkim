package capabilityd

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"log"
	"net/url"
	"strings"
	"sync"

	browserruntime "github.com/yeomyeonggeori/internkim/internal/browser"
	"github.com/yeomyeonggeori/internkim/internal/capabilities"
	"github.com/yeomyeonggeori/internkim/internal/commandline"
)

const withheldRequestInputField = "withheldRequest"
const shownBodyLimit = 4000
const ledgerBodyLimit = 64 << 10
const keptBodiesLimit = 64

type withheldCall struct {
	Requests []withheldRequestRecord `json:"requests"`
	ResumeAt int                     `json:"resumeAt"`
	Place    browserPlace            `json:"place,omitempty"`
}

type withheldRequestRecord struct {
	browserruntime.WithheldRequest
	BodyBase64 string `json:"bodyBase64,omitempty"`
	KeptBodyID string `json:"keptBodyID,omitempty"`
}

type keptBody struct {
	requester string
	body      string
}

type keptRequestBodies struct {
	mutex  sync.Mutex
	bodies map[string]keptBody
	order  []string
}

func (kept *keptRequestBodies) keep(requester string, body string) string {
	kept.mutex.Lock()
	defer kept.mutex.Unlock()
	if kept.bodies == nil {
		kept.bodies = map[string]keptBody{}
	}
	for len(kept.order) >= keptBodiesLimit {
		delete(kept.bodies, kept.order[0])
		kept.order = kept.order[1:]
	}
	identifier := newWorkID()
	kept.bodies[identifier] = keptBody{requester: requester, body: body}
	kept.order = append(kept.order, identifier)
	return identifier
}

func (kept *keptRequestBodies) take(requester string, identifier string) (string, bool) {
	kept.mutex.Lock()
	defer kept.mutex.Unlock()
	found, isKept := kept.bodies[identifier]
	if !isKept || found.requester != requester {
		return "", false
	}
	delete(kept.bodies, identifier)
	return found.body, true
}

func errorMessageOf(errorValue error) string {
	if errorValue == nil {
		return ""
	}
	return errorValue.Error()
}

func withheldRequestOf(input json.RawMessage) string {
	var document struct {
		WithheldRequest string `json:"withheldRequest"`
	}
	if json.Unmarshal(input, &document) != nil {
		return ""
	}
	return strings.TrimSpace(document.WithheldRequest)
}

func (service Service) heldResponse(request capabilities.ToolInvokeRequest, held []browserruntime.HeldRequest, run commandline.Run, call withheldCall) capabilities.ToolInvokeResponse {
	message := heldMessage(run, withheldRequestTitles(held), request.ToolName)
	call.ResumeAt += resumeIndexOf(run)
	return service.withheldRequestsResponse(request, held, message, call)
}

func heldMessage(run commandline.Run, titles string, toolName string) string {
	if run.Planned == 0 {
		return fmt.Sprintf("Since the last browser call, the page tried to send %s on its own, which would carry this browser's cookies for that site. Nothing was sent, and %s was not run: the request goes out only if the requester approves exactly this, and %s runs after it.", titles, toolName, toolName)
	}
	return strings.TrimSpace(run.Report(errorMessageOf(run.Interruption)) + "\n\n" + heldStepMessage(run, titles))
}

func resumeIndexOf(run commandline.Run) int {
	if run.IsHeld {
		return len(run.Steps)
	}
	return run.Planned
}

func (service Service) withheldRequestsResponse(request capabilities.ToolInvokeRequest, held []browserruntime.HeldRequest, message string, call withheldCall) capabilities.ToolInvokeResponse {
	toolName := request.ToolName
	titles := withheldRequestTitles(held)
	log.Printf("tool.browser.requests_withheld: tool=%s requests=%s", toolName, titles)
	keepBody := func(body string) string { return service.keptRequestBodies.keep(requesterKeyOf(request.Context), body) }
	target := approvalTargetOf(held, call, keepBody)
	result, _ := json.Marshal(struct {
		ErrorCode      string                      `json:"errorCode"`
		FailureStage   string                      `json:"failureStage"`
		Message        string                      `json:"message"`
		ApprovalTarget capabilities.ApprovalTarget `json:"approvalTarget"`
	}{ErrorCode: "approval_required", FailureStage: "authorization", Message: message, ApprovalTarget: target})
	return capabilities.ToolInvokeResponse{
		Provider:        "device",
		SelectedBackend: capabilities.LLMBackendDevice,
		ToolName:        strings.TrimSpace(toolName),
		Outcome:         capabilities.ToolOutcomeDenied,
		Status:          "denied",
		Content:         message,
		IsError:         true,
		Message:         message,
		ErrorCode:       "approval_required",
		FailureStage:    "authorization",
		Result:          result,
	}
}

func heldStepMessage(run commandline.Run, titles string) string {
	held := fmt.Sprintf("This call made the page send %s, which would carry this browser's cookies for that site. Nothing was sent: it goes out only if the requester approves exactly this.", titles)
	if !run.IsHeld || run.UnrunCount() == 0 {
		return held
	}
	return held + fmt.Sprintf(" It was sent by command %d of %d, and the %d after it will run once it has gone out.", len(run.Steps), run.Planned, run.UnrunCount())
}

func approvalTargetOf(held []browserruntime.HeldRequest, call withheldCall, keepBody func(string) string) capabilities.ApprovalTarget {
	blocks := make([]string, 0, len(held))
	for _, request := range held {
		call.Requests = append(call.Requests, recordOf(request, keepBody))
		blocks = append(blocks, shownRequestBlock(request))
	}
	identity, _ := json.Marshal(call)
	return capabilities.ApprovalTarget{
		InputField: withheldRequestInputField,
		ID:         string(identity),
		Title:      withheldRequestTitles(held),
		Preview:    strings.Join(blocks, "\n\n"),
	}
}

func recordOf(held browserruntime.HeldRequest, keepBody func(string) string) withheldRequestRecord {
	record := withheldRequestRecord{WithheldRequest: held.Request}
	if len(held.Body) > ledgerBodyLimit {
		record.KeptBodyID = keepBody(held.Body)
		return record
	}
	record.BodyBase64 = base64.StdEncoding.EncodeToString([]byte(held.Body))
	return record
}

func requesterKeyOf(toolContext capabilities.ToolInvokeContext) string {
	return strings.ToLower(strings.TrimSpace(toolContext.RequesterEmail))
}

func withheldRequestTitles(held []browserruntime.HeldRequest) string {
	titles := make([]string, 0, len(held))
	for _, request := range held {
		titles = append(titles, request.Request.Method+" "+originOf(request.Request.URL))
	}
	return strings.Join(titles, ", ")
}

func originOf(address string) string {
	parsed, errorValue := url.Parse(address)
	if errorValue != nil || parsed.Host == "" {
		return address
	}
	return parsed.Scheme + "://" + parsed.Host
}

func shownRequestBlock(held browserruntime.HeldRequest) string {
	lines := append([]string{held.Request.Method + " " + held.Request.URL}, shownBodyLines(held)...)
	return strings.Join(lines, "\n")
}

func shownBodyLines(held browserruntime.HeldRequest) []string {
	if held.Request.IsBodyMissing {
		return []string{"(the browser did not report what this request carries)"}
	}
	if held.Body == "" {
		return nil
	}
	if fields := browserruntime.FormFields(browserruntime.ContentTypeOf(held.Request.Headers), held.Body); len(fields) > 0 {
		return formFieldLines(fields)
	}
	return []string{shownRawBody(held.Body)}
}

func formFieldLines(fields []browserruntime.FormField) []string {
	lines := []string{}
	for _, field := range fields {
		if field.Filename != "" {
			lines = append(lines, fmt.Sprintf("%s: (file %s, %d bytes)", field.Name, field.Filename, len(field.Value)))
			continue
		}
		lines = append(lines, field.Name+": "+shownRawBody(field.Value))
	}
	return lines
}

func shownRawBody(body string) string {
	if len(body) <= shownBodyLimit {
		return body
	}
	return body[:shownBodyLimit] + fmt.Sprintf("\n(%d more bytes not shown)", len(body)-shownBodyLimit)
}

func (service Service) refusalOfAnUnapprovedResend(ctx context.Context, request capabilities.ToolInvokeRequest) (capabilities.ToolInvokeResponse, bool) {
	if withheldRequestOf(request.Input) == "" {
		return capabilities.ToolInvokeResponse{}, false
	}
	if !isCarriedOutOnAHold(request) {
		return deviceBrowserFailedResponse(request.ToolName, withheldRequestInputField+" is set only by the requester's approval of a withheld request; call the tool without it"), true
	}
	return service.refusalUnlessTheLedgerRedeems(ctx, request)
}

func withTheSentNote(response capabilities.ToolInvokeResponse, sentNote string) capabilities.ToolInvokeResponse {
	if response.Content == "" {
		response.Content = sentNote + " Read the page to see what the site answered."
		return response
	}
	response.Content = sentNote + "\n\n" + response.Content
	return response
}
