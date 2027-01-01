package capabilityd

import (
	"context"
	"fmt"
	"strings"

	"github.com/yeomyeonggeori/internkim/internal/capabilities"
	"github.com/yeomyeonggeori/internkim/internal/personname"
)

const personHintField = "personHint"
const personHintsField = "personHints"
const messageSendChannelField = "channelID"

func (service Service) resolveMessageSendTarget(ctx context.Context, request capabilities.ToolInvokeRequest) (capabilities.ToolInvokeResponse, error) {
	input, errorValue := decodePlatformMessageSendInput(request.Input)
	if errorValue != nil {
		return platformToolErrorResponse(request.ToolName, platformToolStaticFailure("invalid_input", "input_decode", errorValue.Error())), nil
	}
	switch input.DeliveryTarget.Type {
	case "directMessage":
		return service.resolveMessageDirectTarget(ctx, request, input.DeliveryTarget), nil
	case "channel":
		return service.resolveMessageChannelTarget(ctx, request, input)
	}
	return capabilityToolWithoutTargetResponse(request.ToolName), nil
}

func (service Service) resolveMessageDirectTarget(ctx context.Context, request capabilities.ToolInvokeRequest, deliveryTarget platformMessageDeliveryTarget) capabilities.ToolInvokeResponse {
	if len(deliveryTarget.PersonHints) > 0 {
		return service.severalPeopleApprovalTargetResponse(ctx, request, personHintsField, deliveryTarget.PersonHints)
	}
	if deliveryTarget.PersonHint == "" {
		return capabilityToolWithoutTargetResponse(request.ToolName)
	}
	return service.onePersonApprovalTargetResponse(ctx, request, personHintField, deliveryTarget.PersonHint)
}

func (service Service) onePersonApprovalTargetResponse(ctx context.Context, request capabilities.ToolInvokeRequest, inputField string, personHint string) capabilities.ToolInvokeResponse {
	language := request.Context.ResponseLanguage
	directory, failure, isRefused := service.companyDirectory(ctx)
	if isRefused {
		return platformDMErrorResponse(request.ToolName, failure)
	}
	person, failure, isRefused := personNamedBy(personHint, directory, language)
	if isRefused {
		return platformDMErrorResponse(request.ToolName, failure)
	}
	return capabilityToolTargetResponse(request.ToolName, capabilities.ApprovalTarget{
		InputField: inputField,
		ID:         person.MemberID,
		Title:      personname.Render(person.Name, language),
		Address:    addressesTheirNamesLeaveOpen([]directoryPerson{person}, directory, language),
	})
}

func (service Service) severalPeopleApprovalTargetResponse(ctx context.Context, request capabilities.ToolInvokeRequest, inputField string, personHints []string) capabilities.ToolInvokeResponse {
	language := request.Context.ResponseLanguage
	directory, failure, isRefused := service.companyDirectory(ctx)
	if isRefused {
		return platformDMErrorResponse(request.ToolName, failure)
	}
	people, failure, isRefused := peopleNamedBy(personHints, directory, language)
	if isRefused {
		return platformDMErrorResponse(request.ToolName, failure)
	}
	identifiers := make([]string, 0, len(people))
	names := make([]string, 0, len(people))
	for _, person := range people {
		identifiers = append(identifiers, person.MemberID)
		names = append(names, personname.Render(person.Name, language))
	}
	return capabilityToolTargetResponse(request.ToolName, capabilities.ApprovalTarget{
		InputField: inputField,
		IDs:        identifiers,
		Title:      strings.Join(names, "; "),
		Address:    addressesTheirNamesLeaveOpen(people, directory, language),
	})
}

func addressesTheirNamesLeaveOpen(people []directoryPerson, directory []directoryPerson, language string) string {
	addresses := []string{}
	for _, person := range people {
		address := strings.TrimSpace(person.Email)
		if address != "" && !isNamedApart(person, directory, language) {
			addresses = append(addresses, address)
		}
	}
	return strings.Join(addresses, "; ")
}

func isNamedApart(person directoryPerson, directory []directoryPerson, language string) bool {
	resolution := resolveHint(personname.Render(person.Name, language), directory, nil)
	return resolution.Outcome == hintResolved && resolution.Match.MemberID == person.MemberID
}

func (service Service) resolveMessageChannelTarget(ctx context.Context, request capabilities.ToolInvokeRequest, input platformMessageSendInput) (capabilities.ToolInvokeResponse, error) {
	channels, errorValue := service.channelsTheRequesterMayName(ctx, request.Context)
	if errorValue != nil {
		return capabilityToolWithoutTargetResponse(request.ToolName), nil
	}
	channel, failure, isRefused := channelNamedBy(input.DeliveryTarget, channels)
	if isRefused {
		return platformDMErrorResponse(request.ToolName, failure), nil
	}
	return service.channelMessageTargetResponse(ctx, request, channel, input.draft()), nil
}

func (service Service) channelsTheRequesterMayName(ctx context.Context, toolContext capabilities.ToolInvokeContext) ([]chatdChannel, error) {
	requesterPubkeyHex, errorValue := service.requesterKey(ctx, toolContext)
	if errorValue != nil {
		return nil, errorValue
	}
	listed, errorValue := service.channelsTheRequesterSees(ctx, requesterPubkeyHex)
	return namedChannels(listed), errorValue
}

func channelNamedBy(target platformMessageDeliveryTarget, channels []chatdChannel) (chatdChannel, platformDMFailure, bool) {
	if target.ChannelID != "" {
		if channel, isFound := itemWithHintIdentifier(target.ChannelID, channels); isFound {
			return channel, platformDMFailure{}, false
		}
		return chatdChannel{}, platformDMStaticFailure("channel_not_found", "channel_resolve",
			fmt.Sprintf("channelID %q is not a channel on this messenger; name the channel with channelName instead", target.ChannelID)), true
	}
	resolution := resolveHint(target.ChannelName, channels, nil)
	if resolution.Outcome == hintResolved {
		return resolution.Match, platformDMFailure{}, false
	}
	return chatdChannel{}, messageChannelQuestion(target.ChannelName, resolution), true
}

func (service Service) channelMessageTargetResponse(ctx context.Context, request capabilities.ToolInvokeRequest, channel chatdChannel, draft mentioningDraft) capabilities.ToolInvokeResponse {
	target := capabilities.ApprovalTarget{
		InputField: messageSendChannelField,
		ID:         strings.TrimSpace(channel.ChannelID),
		Title:      channelTitle(channel),
	}
	written, response, isRefused := service.withMentionsResolved(ctx, request, target.ID, draft)
	if isRefused {
		return response
	}
	if written.Mentions != nil {
		target.Title = fmt.Sprintf("%s, mentioning %s", target.Title, strings.Join(written.Names, ", "))
		target.Preview = written.Text
	}
	return capabilityToolTargetResponse(request.ToolName, target)
}

func messageChannelQuestion(channelName string, resolution hintResolution[chatdChannel]) platformDMFailure {
	var failure platformDMFailure
	switch resolution.Outcome {
	case hintAmbiguous:
		message := fmt.Sprintf("%q matches more than one channel: %s. Ask which one is meant, naming each by its ID.", channelName, channelList(resolution.Candidates))
		failure = platformDMStaticFailure("interaction_required", "target_resolution", message)
	case hintApproximate:
		message := fmt.Sprintf("no channel is called %q; the nearest are: %s. Ask whether one of them was meant, offering \"none of these\" as a choice.", channelName, channelList(resolution.Candidates))
		failure = platformDMStaticFailure("interaction_required", "target_resolution", message)
	default:
		return platformDMStaticFailure("channel_not_found", "channel_resolve", fmt.Sprintf("no channel is called %q on this messenger", channelName))
	}
	failure.Retryable = true
	failure.SafeRetry = true
	return failure
}

func channelList(channels []chatdChannel) string {
	titles := make([]string, 0, len(channels))
	for _, channel := range channels {
		titles = append(titles, channelCandidate(channel))
	}
	return strings.Join(titles, "; ")
}
