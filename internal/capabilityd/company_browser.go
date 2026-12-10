package capabilityd

import (
	"cmp"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"log"
	"strings"

	browserruntime "github.com/yeomyeonggeori/internkim/internal/browser"
	"github.com/yeomyeonggeori/internkim/internal/browserstation"
	"github.com/yeomyeonggeori/internkim/internal/capabilities"
	"github.com/yeomyeonggeori/internkim/internal/commandline"
)

const (
	browserReadToolName = "browser_read"
	browserActToolName  = "browser_act"
	browserProvider     = "device"
)

type browserCall struct {
	station  browserstation.Request
	resumeAt int
	place    commandline.Place
}

func (service Service) companyStations() browserstation.Pool {
	return browserstation.Pool{
		Browsers:         service.DeviceBrowsers,
		Guards:           service.browserRequestGuards,
		AgentBrowserPath: service.Configuration.WithDefaults().AgentBrowserPath,
		Runner:           service.browserCommandRunner(),
	}
}

func (service Service) deviceBrowserRuntime(ctx context.Context, requestContext capabilities.ToolInvokeContext) (browserruntime.AgentBrowserRuntime, error) {
	return service.companyStations().RuntimeOf(ctx, requestContext.RequesterEmail)
}

func (service Service) browserCallOf(request capabilities.ToolInvokeRequest) (browserCall, string) {
	input, errorValue := decodeCommandLinesInput(request.Input)
	if errorValue != nil {
		return browserCall{}, errorValue.Error()
	}
	call := browserCall{station: browserstation.Request{
		Requester: requesterKeyOf(request.Context),
		Kind:      commandKindByToolName[request.ToolName],
		Commands:  input.Commands,
	}}
	approved := withheldRequestOf(request.Input)
	if approved == "" {
		return call, ""
	}
	var withheld withheldCall
	if errorValue := json.Unmarshal([]byte(approved), &withheld); errorValue != nil || len(withheld.Requests) == 0 || withheld.ResumeAt < 0 {
		return browserCall{}, "the approved withheld request is not one this browser recorded; nothing was sent"
	}
	resend, errorValue := service.approvedResend(requesterKeyOf(request.Context), withheld.Requests)
	if errorValue != nil {
		return browserCall{}, errorValue.Error()
	}
	call.station.Resend, call.station.ResumeAt, call.resumeAt = resend, withheld.ResumeAt, withheld.ResumeAt
	call.place = cmp.Or(withheld.Place, commandline.TheCompanyComputer)
	return call, ""
}

func (service Service) browserResponse(request capabilities.ToolInvokeRequest, call browserCall, answer browserstation.Answer) (capabilities.ToolInvokeResponse, error) {
	if answer.Unsent != nil {
		log.Printf("tool.browser.resend_failed: request=%s %s: %s", answer.Unsent.Request.Method, answer.Unsent.Request.URL, answer.Unsent.Reason)
		return deviceBrowserFailedResponse(request.ToolName, fmt.Sprintf("the approved %s %s was not sent: %s; sent before it: %s", answer.Unsent.Request.Method, answer.Unsent.Request.URL, answer.Unsent.Reason, sentRequestsOf(answer))), nil
	}
	if answer.Refusal != "" {
		return deviceBrowserFailedResponse(request.ToolName, refusalNamingTheAct(answer.Refusal, answer.ChangesWhatItRunsOn, browserActToolName)), nil
	}
	response, errorValue := service.ranResponse(request, call, answer)
	if errorValue != nil || len(answer.Sent) == 0 {
		return response, errorValue
	}
	log.Printf("tool.browser.requests_resent: tool=%s requests=%s", request.ToolName, sentRequestsOf(answer))
	return withTheSentNote(response, "The requester approved, and the browser sent: "+sentRequestsOf(answer)+"."), nil
}

func (service Service) ranResponse(request capabilities.ToolInvokeRequest, call browserCall, answer browserstation.Answer) (capabilities.ToolInvokeResponse, error) {
	if len(answer.Withheld) > 0 {
		return service.heldResponse(request, answer.Withheld, answer.Run, withheldCall{ResumeAt: call.resumeAt, Place: call.place}), nil
	}
	return commandLinesResponse(request.ToolName, browserProvider, answer.Run, interruptionAsItSays)
}

func sentRequestsOf(answer browserstation.Answer) string {
	sent := make([]string, 0, len(answer.Sent))
	for _, request := range answer.Sent {
		sent = append(sent, request.Method+" "+request.URL)
	}
	return strings.Join(sent, ", ")
}

func (service Service) approvedResend(requester string, requests []withheldRequestRecord) ([]browserruntime.HeldRequest, error) {
	resend := make([]browserruntime.HeldRequest, 0, len(requests))
	for _, withheld := range requests {
		body, errorValue := service.approvedBody(requester, withheld)
		if errorValue != nil {
			return nil, errorValue
		}
		resend = append(resend, browserruntime.HeldRequest{Request: withheld.WithheldRequest, Body: body})
	}
	return resend, nil
}

func (service Service) approvedBody(requester string, withheld withheldRequestRecord) (string, error) {
	if withheld.IsBodyMissing {
		return "", fmt.Errorf("the approved %s %s was not sent: the browser never reported what it carries", withheld.Method, withheld.URL)
	}
	if withheld.KeptBodyID == "" {
		decoded, errorValue := base64.StdEncoding.DecodeString(withheld.BodyBase64)
		if errorValue != nil {
			return "", fmt.Errorf("the approved %s %s carries a body this browser cannot read; nothing was sent", withheld.Method, withheld.URL)
		}
		return string(decoded), nil
	}
	body, isKept := service.keptRequestBodies.take(requester, withheld.KeptBodyID)
	if !isKept {
		return "", fmt.Errorf("the approved %s %s carried a body too large for the ledger, which only this browser service's memory kept, and the service has restarted since or sent it already; nothing was sent, so repeat the action to ask the requester again", withheld.Method, withheld.URL)
	}
	return body, nil
}
