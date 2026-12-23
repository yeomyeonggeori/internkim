package capabilities

import (
	"encoding/json"

	"github.com/yeomyeonggeori/internkim/pkg/capabilityprotocol"
)

const (
	ExecutionModeDevice = capabilityprotocol.ExecutionModeDevice
	ExecutionModeRemote = capabilityprotocol.ExecutionModeRemote
	ExecutionModeAuto   = capabilityprotocol.ExecutionModeAuto

	LLMBackendDevice = capabilityprotocol.LLMBackendDevice
	LLMBackendRemote = capabilityprotocol.LLMBackendRemote

	CapabilityAvailable    = capabilityprotocol.CapabilityAvailable
	CapabilityNotConnected = capabilityprotocol.CapabilityNotConnected
	CapabilityNotReady     = capabilityprotocol.CapabilityNotReady
	CapabilityNotAllowed   = capabilityprotocol.CapabilityNotAllowed

	ToolOutcomeSucceeded = capabilityprotocol.ToolOutcomeSucceeded
	ToolOutcomeFailed    = capabilityprotocol.ToolOutcomeFailed
	ToolOutcomeDenied    = capabilityprotocol.ToolOutcomeDenied

	OrderedByRequester = capabilityprotocol.OrderedByRequester
	OrderedByCompany   = capabilityprotocol.OrderedByCompany
	OrderedByHold      = capabilityprotocol.OrderedByHold
)

type Descriptor = capabilityprotocol.Descriptor
type DirectCallRedemption = capabilityprotocol.DirectCallRedemption
type DirectCallRedeemed = capabilityprotocol.DirectCallRedeemed
type ToolDescriptor = capabilityprotocol.ToolDescriptor
type CompletionEvidenceDescriptor = capabilityprotocol.CompletionEvidenceDescriptor
type ToolResultContract = capabilityprotocol.ToolResultContract
type ResourceEffectContract = capabilityprotocol.ResourceEffectContract
type ResourceEffect = capabilityprotocol.ResourceEffect
type ToolOutcome = capabilityprotocol.ToolOutcome
type ResourceEffectIdentity = capabilityprotocol.ResourceEffectIdentity
type AvailabilityMetadata = capabilityprotocol.AvailabilityMetadata
type IdempotencyMetadata = capabilityprotocol.IdempotencyMetadata
type RegistryResponse = capabilityprotocol.RegistryResponse
type ToolInvokeRequest = capabilityprotocol.ToolInvokeRequest
type ToolInvokeContext = capabilityprotocol.ToolInvokeContext
type ToolInvokeTransport = capabilityprotocol.ToolInvokeTransport
type WorkspaceFile = capabilityprotocol.WorkspaceFile
type OpenedFile = capabilityprotocol.OpenedFile
type ActorContext = capabilityprotocol.ActorContext
type ToolInvokeResponse = capabilityprotocol.ToolInvokeResponse
type ApprovalTarget = capabilityprotocol.ApprovalTarget
type ResourceScope = capabilityprotocol.ResourceScope
type DenialResult = capabilityprotocol.DenialResult
type RecoveryAction = capabilityprotocol.RecoveryAction
type RecoveryHint = capabilityprotocol.RecoveryHint

func ProjectResourceEffects(contract *ToolResultContract, result json.RawMessage) ([]ResourceEffect, error) {
	return capabilityprotocol.ProjectResourceEffects(contract, result)
}

func canonicalizeDescriptors(descriptors []Descriptor) []Descriptor {
	return capabilityprotocol.MustCanonicalizeModelVisibleDescriptors(descriptors)
}

func BrowserToolDescriptors() []Descriptor {
	return capabilityprotocol.BrowserToolDescriptors()
}

func RegistryDescriptors(registry RegistryResponse) []Descriptor {
	if len(registry.Capabilities) > 0 {
		return registry.Capabilities
	}
	return registry.DeviceCapabilities
}

func descriptorsTheRecordAndTheCompanyAnswer() []Descriptor {
	descriptors := []Descriptor{}
	for _, descriptor := range capabilityprotocol.GeneratedToolDescriptorSet() {
		if descriptor.AnsweredBy != capabilityprotocol.AnsweredByRecord && descriptor.AnsweredBy != capabilityprotocol.AnsweredByCompany {
			continue
		}
		descriptors = append(descriptors, descriptor)
	}
	return descriptors
}

func WebDescriptors() []Descriptor {
	return canonicalizeDescriptors(capabilityprotocol.MustGeneratedToolDescriptors("web_search", "web_fetch"))
}

func FileDescriptors() []Descriptor {
	return canonicalizeDescriptors(capabilityprotocol.MustGeneratedToolDescriptors("document_read", "image_read", "image_generate"))
}

func PlatformMessageDescriptors() []Descriptor {
	return canonicalizeDescriptors(capabilityprotocol.MustGeneratedToolDescriptors(
		"message_context",
		"message_search",
		"message_send",
		"message_update",
		"message_delete",
	))
}

func TaskToolDescriptors() []Descriptor {
	return canonicalizeDescriptors(capabilityprotocol.MustGeneratedToolDescriptors(
		"task_add",
		"task_board_get",
		"task_get",
		"task_list",
		"task_update",
		"task_delete",
		"person_list",
	))
}

func CalendarDescriptors() []Descriptor {
	return canonicalizeDescriptors(capabilityprotocol.MustGeneratedToolDescriptors(
		"event_add",
		"event_list",
		"event_update",
		"event_delete",
	))
}

func MailDescriptors() []Descriptor {
	return canonicalizeDescriptors(capabilityprotocol.MustGeneratedToolDescriptors(
		"mail_connection_status",
		"mail_connection_start",
		"mail_mailbox_list",
		"mail_message_list",
		"mail_message_search",
		"mail_message_read",
		"mail_attachment_read",
		"mail_message_send",
		"mail_message_move",
		"mail_message_mark",
	))
}

func ArtifactDescriptors() []Descriptor {
	return canonicalizeDescriptors(capabilityprotocol.MustGeneratedToolDescriptors("artifact_review"))
}

func DefaultToolDescriptors() []Descriptor {
	descriptors := BrowserToolDescriptors()
	descriptors = append(descriptors, capabilityprotocol.DesktopToolDescriptors()...)
	descriptors = append(descriptors, capabilityprotocol.SecretToolDescriptors()...)
	descriptors = append(descriptors, capabilityprotocol.ConnectionToolDescriptors()...)
	descriptors = append(descriptors, descriptorsTheRecordAndTheCompanyAnswer()...)
	return canonicalizeDescriptors(descriptors)
}

func RoutingCandidates() []string {
	return capabilityprotocol.RoutingCandidates()
}
