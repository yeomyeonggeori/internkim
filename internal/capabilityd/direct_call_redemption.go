package capabilityd

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

const admindDirectCallRedemptionPath = "/capability/api/direct-call/redeem"

func directCallRedemptionOf(request capabilities.ToolInvokeRequest) capabilities.DirectCallRedemption {
	return capabilities.DirectCallRedemption{
		DirectCallID:      strings.TrimSpace(request.Context.DirectCallID),
		RequesterPersonID: request.Context.RequesterPersonID,
		ToolName:          strings.TrimSpace(request.ToolName),
		ToolInput:         json.RawMessage(emptyObjectIfBlank(request.Input)),
	}
}

func (service Service) redeemDirectCall(ctx context.Context, request capabilities.ToolInvokeRequest) (string, error) {
	document, errorValue := json.Marshal(directCallRedemptionOf(request))
	if errorValue != nil {
		return "", errorValue
	}
	ctx, cancel := context.WithTimeout(ctx, heldCallRedemptionTimeout)
	defer cancel()
	httpRequest, errorValue := http.NewRequestWithContext(ctx, http.MethodPost, admindRequesterURL(admindDirectCallRedemptionPath), bytes.NewReader(document))
	if errorValue != nil {
		return "", errorValue
	}
	httpRequest.Header.Set("Content-Type", "application/json")
	response, errorValue := service.askAdmindAsTheRequester(httpRequest, "")
	if errorValue != nil {
		return "", fmt.Errorf("admind, which recorded the call, could not be asked: %w", errorValue)
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return "", fmt.Errorf("admind refused the call: %s", refusalReasonOf(response))
	}
	var redeemed capabilities.DirectCallRedeemed
	if errorValue := json.NewDecoder(response.Body).Decode(&redeemed); errorValue != nil {
		return "", fmt.Errorf("admind answered the redemption with something unreadable: %w", errorValue)
	}
	return redeemed.OrderedBy, nil
}
