package capabilityd

import (
	"strings"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
)

func isTheRequestersOwnConversation(toolContext capabilities.ToolInvokeContext, recipients []directoryPerson) bool {
	return hasArrivedOnAConversation(toolContext) && isOnlyTheRequester(toolContext, recipients)
}

func isOnlyTheRequester(toolContext capabilities.ToolInvokeContext, people []directoryPerson) bool {
	if len(people) == 0 {
		return false
	}
	for _, person := range people {
		if !isTheRequester(toolContext, person) {
			return false
		}
	}
	return true
}

func isTheRequester(toolContext capabilities.ToolInvokeContext, person directoryPerson) bool {
	requesterPersonID := strings.TrimSpace(toolContext.RequesterPersonID)
	requesterEmail := strings.TrimSpace(toolContext.RequesterEmail)
	return (requesterPersonID != "" && strings.TrimSpace(person.MemberID) == requesterPersonID) ||
		(requesterEmail != "" && strings.EqualFold(strings.TrimSpace(person.Email), requesterEmail))
}

func (input platformMessageSendInput) toTheRequestersOwnConversation() platformMessageSendInput {
	input.DeliveryTarget.PersonHint = ""
	input.DeliveryTarget.PersonHints = nil
	return input
}
