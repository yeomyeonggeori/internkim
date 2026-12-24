package capabilityd

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"slices"
	"strings"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

const (
	secretRequestToolName = "secret_request"
	secretProvider        = "secret"
)

type secretRequirement struct {
	Owner         string   `json:"owner,omitempty"`
	Name          string   `json:"name"`
	Purpose       string   `json:"purpose"`
	BindingKind   string   `json:"bindingKind"`
	BindingTarget string   `json:"bindingTarget"`
	PlainFields   []string `json:"plainFields"`
	SecretFields  []string `json:"secretFields"`
}

func (requirement secretRequirement) asksForTheSameAs(other secretRequirement) bool {
	return requirement.Owner == other.Owner &&
		requirement.Name == other.Name &&
		requirement.BindingKind == other.BindingKind &&
		requirement.BindingTarget == other.BindingTarget &&
		slices.Equal(requirement.PlainFields, other.PlainFields) &&
		slices.Equal(requirement.SecretFields, other.SecretFields)
}

type secretRequestInput struct {
	secretRequirement
	Handoff string `json:"handoff"`
}

type secretRequestResult struct {
	Ended string `json:"ended"`
	Name  string `json:"name"`
}

func (service Service) invokeSecretRequestTool(ctx context.Context, request capabilities.ToolInvokeRequest) (capabilities.ToolInvokeResponse, error) {
	var input secretRequestInput
	if errorValue := decodeBrowserToolInput(request.Input, &input); errorValue != nil {
		return capabilityInvalidInputResponse(request.ToolName, errorValue), nil
	}
	if handoffID := strings.TrimSpace(input.Handoff); handoffID != "" {
		return service.reportTheSecretPage(ctx, request, handoffID, input.Name)
	}
	return service.handTheSecretPageOver(ctx, request, input.secretRequirement), nil
}

func (service Service) handTheSecretPageOver(ctx context.Context, request capabilities.ToolInvokeRequest, requirement secretRequirement) capabilities.ToolInvokeResponse {
	requester := requesterKeyOf(request.Context)
	if requester == "" || strings.TrimSpace(request.Context.ConversationID) == "" {
		return commandFailedResponse(request.ToolName, secretProvider, nobodyToHandOverToMessage)
	}
	if open, isOpen := service.pageStillOpenFor(service.secretHandoffs, requester, service.letGoOfTheSecretPage); isOpen {
		return secretPageStillOpenResponse(request, open, requirement)
	}
	if refusal := service.refusalToKeepTheCompanys(ctx, requester, requirement); refusal != "" {
		return commandFailedResponse(request.ToolName, secretProvider, refusal+", so no page was opened for "+requirement.Name+" and nothing was asked of the requester")
	}
	handoff := openHandoff{
		handoffID:   newWorkID(),
		requester:   requester,
		place:       theSecretPage,
		step:        requirement.Purpose,
		requirement: &requirement,
		askedIn:     askingPlaceOf(request.Context),
		expiresAt:   time.Now().Add(browserHandoffLifetime),
	}
	if errorValue := service.registerHandoffWithTheRelay(ctx, handoff); errorValue != nil {
		return commandFailedResponse(request.ToolName, secretProvider, errorValue.Error()+"; nothing was asked of the requester")
	}
	service.secretHandoffs.open(handoff)
	log.Printf("tool.secret.page_handed_over: handoff=%s expiresAt=%s", handoff.handoffID, handoff.expiresAt.UTC().Format(time.RFC3339))
	go service.watchUntilItEnds(service.secretHandoffs, handoff, service.letGoOfTheSecretPage)
	return handoffRequiredResponse(request.ToolName, handoff)
}

func (service Service) refusalToKeepTheCompanys(ctx context.Context, requester string, requirement secretRequirement) string {
	if requirement.Owner != companySecretOwner {
		return ""
	}
	if service.secrets == nil {
		return "the company app keeps the company's secrets, and this host reaches none"
	}
	refusal, errorValue := service.secrets.RefusalToKeep(ctx, theCompanysOwn(requester), requirement.Name)
	if errorValue != nil {
		return errorValue.Error()
	}
	return refusal
}

func (service Service) letGoOfTheSecretPage(handoff openHandoff) {
	if _, isEnded := service.secretHandoffs.end(handoff.requester, handoff.handoffID); isEnded {
		log.Printf("tool.secret.page_ended: handoff=%s", handoff.handoffID)
	}
}

func (service Service) reportTheSecretPage(ctx context.Context, request capabilities.ToolInvokeRequest, handoffID string, name string) (capabilities.ToolInvokeResponse, error) {
	if !isCarriedOutOnAHold(request) {
		return commandFailedResponse(request.ToolName, secretProvider, handoffInputField+" is set only by the runtime once the requester has had the page; call "+secretRequestToolName+" without it"), nil
	}
	if refusal, isRefused := service.refusalUnlessTheLedgerRedeems(ctx, request); isRefused {
		return refusal, nil
	}
	status, errorValue := service.handoffStatusAtTheRelay(ctx, handoffID)
	if errorValue != nil {
		return commandFailedResponse(request.ToolName, secretProvider, errorValue.Error()), nil
	}
	if !status.hasEnded() {
		return pageUnfinishedResponse(request.ToolName, secretProvider), nil
	}
	service.letGoOfTheSecretPage(openHandoff{requester: requesterKeyOf(request.Context), handoffID: handoffID})
	document, errorValue := json.Marshal(secretRequestResult{Ended: status.endedAs(), Name: name})
	if errorValue != nil {
		return capabilities.ToolInvokeResponse{}, errorValue
	}
	return capabilitySuccessResponseFrom(request.ToolName, "ok", document, capabilityResponseOrigin{
		Provider:        secretProvider,
		SelectedBackend: capabilities.LLMBackendDevice,
	})
}

func secretPageStillOpenResponse(request capabilities.ToolInvokeRequest, open openHandoff, requirement secretRequirement) capabilities.ToolInvokeResponse {
	if open.askedIn == askingPlaceOf(request.Context) && open.requirement.asksForTheSameAs(requirement) {
		return handoffRequiredResponse(request.ToolName, open)
	}
	return commandFailedResponse(request.ToolName, secretProvider, fmt.Sprintf(
		"the requester already has a page open to enter %s until they keep it, close it or it ends at %s, so nothing more was asked; wait for it to end",
		open.requirement.Name, open.expiresAt.UTC().Format(time.RFC3339)))
}
