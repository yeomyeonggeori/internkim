package capabilityd

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"strings"
	"time"

	browserruntime "github.com/yeomyeonggeori/internkim/internal/browser"
	"github.com/yeomyeonggeori/internkim/internal/browserstation"
	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

const browserHandoffToolName = "browser_handoff"
const handoffInputField = "handoff"
const browserHandoffLifetime = 15 * time.Minute
const handoffWatchInterval = 2 * time.Second
const longestLettingGo = 15 * time.Second

const nobodyToHandOverToMessage = "a step is handed only to a person who asked in a conversation, and this call came from none, so nothing was handed over"

const appTooOldToHandOverMessage = "the internkim app on the requester's computer is too old to hand its browser over, so nothing was handed over. " +
	"The browser is on the company computer from here on: open the address again and hand it over there."

var errNoWebPageToHandOver = errors.New("the browser shows no web page, so there is nothing to hand over; open the page that needs the requester first")

type browserHandoffInput struct {
	Because string `json:"because"`
	Step    string `json:"step"`
	Handoff string `json:"handoff"`
}

type browserHandoffResult struct {
	Ended                string `json:"ended"`
	Origin               string `json:"origin"`
	SignInOrigin         string `json:"signInOrigin"`
	SignInCookiesChanged *bool  `json:"signInCookiesChanged,omitempty"`
}

func (service Service) invokeBrowserHandoffTool(ctx context.Context, request capabilities.ToolInvokeRequest) (capabilities.ToolInvokeResponse, error) {
	var input browserHandoffInput
	if errorValue := decodeBrowserToolInput(request.Input, &input); errorValue != nil {
		return capabilityInvalidInputResponse(request.ToolName, errorValue), nil
	}
	if handoffID := strings.TrimSpace(input.Handoff); handoffID != "" {
		return service.reportTheHandedBackBrowser(ctx, request, handoffID)
	}
	return service.handTheBrowserOver(ctx, request, input)
}

func (service Service) handTheBrowserOver(ctx context.Context, request capabilities.ToolInvokeRequest, input browserHandoffInput) (capabilities.ToolInvokeResponse, error) {
	requester := requesterKeyOf(request.Context)
	if requester == "" || strings.TrimSpace(request.Context.ConversationID) == "" {
		return deviceBrowserFailedResponse(request.ToolName, nobodyToHandOverToMessage), nil
	}
	if taken, isUntold := service.browserHandoffs.untoldTakeover(requester); isUntold {
		return service.answerOnceHandedBack(ctx, request, taken, ""), nil
	}
	defer service.browserHandoffs.openOneAtATime(requester)()
	if open, isOpen := service.browserHandoffs.openFor(requester); isOpen {
		return handedOverResponse(request.ToolName, open), nil
	}
	handoff, place, errorValue := service.openAHandoff(ctx, openHandoff{requester: requester, because: input.Because, step: input.Step})
	if errorValue != nil {
		return service.notHandedOverResponse(request.ToolName, requester, place, errorValue), nil
	}
	return browserPlacement{place: place}.on(handoffRequiredResponse(request.ToolName, handoff)), nil
}

func (service Service) openAHandoff(ctx context.Context, handoff openHandoff) (openHandoff, browserPlace, error) {
	handoff.handoffID = newWorkID()
	handoff.expiresAt = time.Now().Add(browserHandoffLifetime)
	place, page, errorValue := service.pageInHand(ctx, browserstation.Request{Requester: handoff.requester, Kind: browserstation.KindHandOver, HeldUntil: handoff.expiresAt, HandoffID: handoff.handoffID})
	if errorValue != nil {
		return openHandoff{}, place, errorValue
	}
	handoff.place = place
	handoff.signInOrigin = browserruntime.OriginOf(page.URL)
	handoff.cookieDigest = page.CookieDigest
	handoff.windowed = page.Windowed
	if !isWebPageAddress(page.URL) {
		errorValue = errNoWebPageToHandOver
	} else {
		errorValue = service.registerHandoffWithTheRelay(ctx, handoff)
	}
	if errorValue != nil {
		service.tellTheStationToLetGo(handoff)
		return openHandoff{}, place, errorValue
	}
	service.beginHandoff(handoff)
	return handoff, place, nil
}

func (service Service) tellTheStationToLetGo(handoff openHandoff) {
	ctx, cancel := context.WithTimeout(context.Background(), longestLettingGo)
	defer cancel()
	if _, errorValue := service.stationsAt(handoff.place).Answer(ctx, browserstation.Request{Requester: handoff.requester, Kind: browserstation.KindLetGo}); errorValue != nil {
		log.Printf("tool.browser.still_held: place=%s: %v; that browser is let go when its hold runs out", handoff.place, errorValue)
	}
}

func (service Service) pageInHand(ctx context.Context, request browserstation.Request) (browserPlace, browserstation.Page, error) {
	location, isKnown := service.browserLocations.locationOf(request.Requester)
	if isKnown {
		page, errorValue := service.pageAt(ctx, location.place, request)
		return location.place, page, errorValue
	}
	page, errorValue := service.pageAt(ctx, theRequestersComputer, request)
	if !isTheRequestersComputerAway(errorValue) {
		return theRequestersComputer, page, errorValue
	}
	page, errorValue = service.pageAt(ctx, theCompanyComputer, request)
	return theCompanyComputer, page, errorValue
}

var errAppTooOldToHandOver = errors.New(appTooOldToHandOverMessage)

func (service Service) pageAt(ctx context.Context, place browserPlace, request browserstation.Request) (browserstation.Page, error) {
	answer, errorValue := service.stationsAt(place).Answer(ctx, request)
	if errorValue != nil {
		return browserstation.Page{}, errorValue
	}
	if answer.Page == nil {
		return browserstation.Page{}, errAppTooOldToHandOver
	}
	return *answer.Page, nil
}

func (service Service) stationsAt(place browserPlace) browserStations {
	if place == theRequestersComputer && service.requesterBrowserStations != nil {
		return service.requesterBrowserStations
	}
	if place == theRequestersComputer {
		return noBrowserStations{}
	}
	return service.companyStations()
}

func (service Service) notHandedOverResponse(toolName string, requester string, place browserPlace, errorValue error) capabilities.ToolInvokeResponse {
	placement := browserPlacement{place: place}
	switch {
	case errors.Is(errorValue, browserruntime.ErrDeviceBrowsersFull):
		return service.deviceBrowsersFullResponse(toolName)
	case errors.Is(errorValue, errAppTooOldToHandOver):
		service.browserLocations.pin(requester, theCompanyComputer)
		return placement.on(deviceBrowserFailedResponse(toolName, appTooOldToHandOverMessage))
	case isTheRequestersComputerAway(errorValue):
		return placement.on(deviceBrowserFailedResponse(toolName, pageOutOfReachMessage))
	case errors.Is(errorValue, errNoWebPageToHandOver):
		return placement.on(deviceBrowserFailedResponse(toolName, errorValue.Error()))
	}
	return placement.on(deviceBrowserFailedResponse(toolName, errorValue.Error()+"; nothing was handed over"))
}

func (service Service) beginHandoff(handoff openHandoff) {
	service.handedElsewhere.forget(handoff.requester)
	service.browserLocations.record(handoff.requester, handoff.place)
	service.browserHandoffs.open(handoff)
	log.Printf("tool.browser.handed_over: handoff=%s because=%s place=%s origin=%s expiresAt=%s", handoff.handoffID, handoff.because, handoff.place, handoff.signInOrigin, handoff.expiresAt.UTC().Format(time.RFC3339))
	go service.watchUntilItEnds(service.browserHandoffs, handoff, service.letGoOfTheBrowser)
}

func (service Service) watchUntilItEnds(handoffs *browserHandoffs, handoff openHandoff, letGo func(openHandoff)) {
	ticker := time.NewTicker(handoffWatchInterval)
	defer ticker.Stop()
	for range ticker.C {
		if open, isOpen := handoffs.openFor(handoff.requester); !isOpen || open.handoffID != handoff.handoffID {
			return
		}
		if service.hasTheHandoffEnded(handoff) {
			letGo(handoff)
			return
		}
	}
}

func (service Service) hasTheHandoffEnded(handoff openHandoff) bool {
	return service.handoffStatusNow(handoff).hasEnded()
}

func (service Service) handoffStatusNow(handoff openHandoff) relayHandoffStatus {
	if time.Now().After(handoff.expiresAt.Add(handoffWatchInterval)) {
		return relayHandoffStatus{Status: "expired"}
	}
	ctx, cancel := context.WithTimeout(context.Background(), handoffWatchInterval)
	defer cancel()
	status, errorValue := service.handoffStatusAtTheRelay(ctx, handoff.handoffID)
	if errorValue != nil {
		log.Printf("tool.browser.handoff_status_unread: handoff=%s: %v", handoff.handoffID, errorValue)
		return relayHandoffStatus{Status: relayHandoffOpen}
	}
	return status
}

func (service Service) pageStillOpenFor(handoffs *browserHandoffs, requester string, letGo func(openHandoff)) (openHandoff, bool) {
	open, isOpen := handoffs.openFor(requester)
	if isOpen && service.hasTheHandoffEnded(open) {
		letGo(open)
		return openHandoff{}, false
	}
	return open, isOpen
}

func pageUnfinishedResponse(toolName string, provider string) capabilities.ToolInvokeResponse {
	return commandFailedResponse(toolName, provider, "the requester answered before finishing the page, so nothing has come of it yet; the page is still open, and calling "+toolName+" again with the same input puts it back to them to finish")
}

func (service Service) letGoOfTheBrowser(handoff openHandoff) {
	service.tellTheStationToLetGo(handoff)
	service.endTheHandoff(handoff)
}

func (service Service) endTheHandoff(handoff openHandoff) {
	if handoff.takeover != nil {
		service.browserLocations.pin(handoff.requester, handoff.place)
	}
	if _, isEnded := service.browserHandoffs.end(handoff.requester, handoff.handoffID); isEnded {
		log.Printf("tool.browser.handed_back: handoff=%s", handoff.handoffID)
	}
}

func (service Service) reportTheHandedBackBrowser(ctx context.Context, request capabilities.ToolInvokeRequest, handoffID string) (capabilities.ToolInvokeResponse, error) {
	if !isCarriedOutOnAHold(request) {
		return deviceBrowserFailedResponse(request.ToolName, handoffInputField+" is set only by the runtime once the requester takes the browser; call browser_handoff without it"), nil
	}
	if refusal, isRefused := service.refusalUnlessTheLedgerRedeems(ctx, request); isRefused {
		return refusal, nil
	}
	status, errorValue := service.handoffStatusAtTheRelay(ctx, handoffID)
	if errorValue != nil {
		return deviceBrowserFailedResponse(request.ToolName, errorValue.Error()), nil
	}
	handoff := service.endedHandoff(requesterKeyOf(request.Context), handoffID, status)
	placement := browserPlacement{place: handoff.place}
	service.browserLocations.record(handoff.requester, handoff.place)
	if status.Status == relayHandoffDone {
		service.browserLocations.pin(handoff.requester, handoff.place)
	}
	page, errorValue := service.pageAt(ctx, handoff.place, browserstation.Request{Requester: handoff.requester, Kind: browserstation.KindTakeBack, CookiesOf: handoff.signInOrigin})
	if errorValue != nil {
		return placement.on(deviceBrowserFailedResponse(request.ToolName, fmt.Sprintf("the hand-over at %s ended as %s, and the browser could not be read afterwards: %v", handoff.signInOrigin, status.endedAs(), errorValue))), nil
	}
	document, errorValue := json.Marshal(handedBackResult(status, handoff, page))
	if errorValue != nil {
		return capabilities.ToolInvokeResponse{}, errorValue
	}
	response, errorValue := capabilitySuccessResponseFrom(request.ToolName, "ok", document, capabilityResponseOrigin{
		Provider:        "device",
		SelectedBackend: capabilities.LLMBackendDevice,
	})
	return placement.on(response), errorValue
}

func (service Service) endedHandoff(requester string, handoffID string, status relayHandoffStatus) openHandoff {
	if open, isOpen := service.browserHandoffs.openFor(requester); isOpen && open.handoffID == handoffID {
		service.endTheHandoff(open)
	}
	if handoff, isKnown := service.browserHandoffs.takeEnded(requester, handoffID); isKnown {
		return handoff
	}
	return openHandoff{handoffID: handoffID, requester: requester, place: status.Place, signInOrigin: status.SignInOrigin}
}

func handedBackResult(status relayHandoffStatus, handoff openHandoff, page browserstation.Page) browserHandoffResult {
	result := browserHandoffResult{Ended: status.endedAs(), Origin: browserruntime.OriginOf(page.URL), SignInOrigin: handoff.signInOrigin}
	if handoff.cookieDigest == "" || page.CookieDigest == "" {
		return result
	}
	isChanged := page.CookieDigest != handoff.cookieDigest
	result.SignInCookiesChanged = &isChanged
	return result
}

func handedOverResponse(toolName string, handoff openHandoff) capabilities.ToolInvokeResponse {
	return deviceBrowserFailedResponse(toolName, fmt.Sprintf(
		"the requester has this browser in their own hands at %s until they hand it back or the hand-over ends at %s, so nothing was done in it; wait for the hand-over to end",
		handoff.signInOrigin, handoff.expiresAt.UTC().Format(time.RFC3339)))
}

func handoffRequiredResponse(toolName string, handoff openHandoff) capabilities.ToolInvokeResponse {
	title := handoff.title()
	message := title + " is ready for the requester to take. It is handed to them when they are asked, and the call answers once they hand it back."
	result, _ := json.Marshal(struct {
		ErrorCode      string                      `json:"errorCode"`
		FailureStage   string                      `json:"failureStage"`
		Message        string                      `json:"message"`
		ApprovalTarget capabilities.ApprovalTarget `json:"approvalTarget"`
	}{ErrorCode: "approval_required", FailureStage: "authorization", Message: message, ApprovalTarget: capabilities.ApprovalTarget{
		InputField: handoffInputField,
		ID:         handoff.handoffID,
		Title:      title,
		Facts:      whatIsHandedOver(handoff),
		HandoffID:  handoff.handoffID,
	}})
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

type handedOverFacts struct {
	LinkOpens  string `json:"linkOpens"`
	DoneIn     string `json:"doneIn,omitempty"`
	FinishedBy string `json:"finishedBy"`
}

func whatIsHandedOver(handoff openHandoff) json.RawMessage {
	document, _ := json.Marshal(handedOverFactsOf(handoff))
	return document
}

func handedOverFactsOf(handoff openHandoff) handedOverFacts {
	switch {
	case handoff.requirement != nil:
		return handedOverFacts{
			LinkOpens:  "a page of their own for entering it, which keeps it sealed from the agent",
			FinishedBy: "saving it on that page",
		}
	case handoff.redirect != nil:
		return handedOverFacts{
			LinkOpens:  "a page that shows what they would allow and takes them to " + handoff.redirect.Host + " to sign in",
			FinishedBy: "allowing it at " + handoff.redirect.Host + ", which brings them back",
		}
	case handoff.place == theRequestersDesktop:
		return handedOverFacts{
			LinkOpens:  "a page that repeats the step, with one button to finish it and one to give it up",
			DoneIn:     whereOnTheirComputer(handoff.app),
			FinishedBy: "pressing the button that finishes the step on the page the link opens",
		}
	case handoff.windowed:
		return handedOverFacts{
			LinkOpens:  "the same step, for doing it from another device",
			DoneIn:     "a Chrome window already in front of the requester on their own computer, with a bar over its top",
			FinishedBy: "pressing the button on that bar that hands the window back",
		}
	}
	return handedOverFacts{
		LinkOpens:  "the agent's browser, live",
		FinishedBy: "pressing the button on that page that hands the browser back",
	}
}

func whereOnTheirComputer(app string) string {
	if app == "" {
		return "the requester's own computer"
	}
	return app + ", already in front of the requester on their own computer"
}

func isWebPageAddress(address string) bool {
	return strings.HasPrefix(address, "https://") || strings.HasPrefix(address, "http://")
}

func decodeBrowserToolInput(input json.RawMessage, value any) error {
	if len(input) == 0 {
		return nil
	}
	if errorValue := json.Unmarshal(input, value); errorValue != nil {
		return errors.New("browser tool input is not valid json: " + errorValue.Error())
	}
	return nil
}
