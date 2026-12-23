package capabilityprotocol

import (
	"encoding/hex"
	"encoding/json"
	"errors"
	"strings"
)

const (
	ExecutionModeDevice = "device"
	ExecutionModeRemote = "remote"
	ExecutionModeAuto   = "auto"

	LLMBackendDevice = "device_local"
	LLMBackendRemote = "remote"

	CapabilityAvailable    = "ok"
	CapabilityNotConnected = "not_connected"
	CapabilityNotReady     = "not_ready"
	CapabilityNotAllowed   = "not_allowed"

	ToolOutcomeSucceeded ToolOutcome = "succeeded"
	ToolOutcomeFailed    ToolOutcome = "failed"
	ToolOutcomeDenied    ToolOutcome = "denied"

	AnsweredByRecord   = "record"
	AnsweredByCompany  = "company"
	AnsweredByLocal    = "local"
	AnsweredByExternal = "external"

	ResourceEffectIdentityID        ResourceEffectIdentity = "id"
	ResourceEffectIdentityPath      ResourceEffectIdentity = "path"
	ResourceEffectIdentityURL       ResourceEffectIdentity = "url"
	ResourceEffectIdentitySingleton ResourceEffectIdentity = "singleton"
)

type ToolOutcome string
type ResourceEffectIdentity string

type ProtocolIdentity struct {
	ProtocolVersion       string `json:"protocolVersion"`
	AggregateProtocolHash string `json:"aggregateProtocolHash"`
}

func GeneratedProtocolIdentity() ProtocolIdentity {
	return ProtocolIdentity{
		ProtocolVersion:       GeneratedProtocolVersion(),
		AggregateProtocolHash: GeneratedAggregateProtocolHash(),
	}
}

func (identity ProtocolIdentity) Validate() error {
	if identity.ProtocolVersion == "" || identity.ProtocolVersion != strings.TrimSpace(identity.ProtocolVersion) {
		return errors.New("protocol version must be a non-empty trimmed string")
	}
	aggregateProtocolHash := identity.AggregateProtocolHash
	if aggregateProtocolHash != strings.TrimSpace(aggregateProtocolHash) {
		return errors.New("aggregate protocol hash must be a 64-character lowercase hexadecimal hash")
	}
	if len(aggregateProtocolHash) != 64 || aggregateProtocolHash != strings.ToLower(aggregateProtocolHash) {
		return errors.New("aggregate protocol hash must be a 64-character lowercase hexadecimal hash")
	}
	if _, errorValue := hex.DecodeString(aggregateProtocolHash); errorValue != nil {
		return errors.New("aggregate protocol hash must be a 64-character lowercase hexadecimal hash")
	}
	return nil
}

type Descriptor struct {
	Name                    string                        `json:"name"`
	CanonicalName           string                        `json:"canonicalName"`
	Namespace               string                        `json:"namespace"`
	NamespaceSummary        string                        `json:"namespaceSummary,omitempty"`
	AnsweredBy              string                        `json:"answeredBy"`
	ModelName               string                        `json:"modelName"`
	ModelVisibility         string                        `json:"modelVisibility"`
	ModelVisible            bool                          `json:"modelVisible"`
	Description             string                        `json:"description,omitempty"`
	Version                 string                        `json:"version"`
	PrivacyClass            string                        `json:"privacyClass"`
	EstimatedLatency        string                        `json:"estimatedLatency"`
	TimeoutSecond           int                           `json:"timeoutSecond,omitempty"`
	RequiresUserPresence    bool                          `json:"requiresUserPresence"`
	WorksOffline            bool                          `json:"worksOffline"`
	RecallSource            bool                          `json:"recallSource,omitempty"`
	InputSchema             json.RawMessage               `json:"inputSchema,omitempty"`
	InputIntentSchema       json.RawMessage               `json:"inputIntentSchema,omitempty"`
	OutputSchema            json.RawMessage               `json:"outputSchema,omitempty"`
	InputSchemaStrict       bool                          `json:"inputSchemaStrict"`
	OutputSchemaStrict      bool                          `json:"outputSchemaStrict"`
	ResultContract          *ToolResultContract           `json:"resultContract,omitempty"`
	PolicyResource          string                        `json:"policyResource,omitempty"`
	SideEffectClass         string                        `json:"sideEffectClass,omitempty"`
	SideEffect              string                        `json:"sideEffect"`
	RequiresApproval        bool                          `json:"requiresApproval,omitempty"`
	ApprovalQuotedField     string                        `json:"approvalQuotedField,omitempty"`
	IsBroughtByEveryHarness bool                          `json:"isBroughtByEveryHarness,omitempty"`
	CompletionEvidence      *CompletionEvidenceDescriptor `json:"completionEvidence,omitempty"`
	Availability            AvailabilityMetadata          `json:"availability"`
	Idempotency             IdempotencyMetadata           `json:"idempotency"`
}

type ToolDescriptor = Descriptor

type AvailabilityMetadata struct {
	State  string `json:"state"`
	Reason string `json:"reason,omitempty"`
}

type IdempotencyMetadata struct {
	Supported bool   `json:"supported"`
	Required  bool   `json:"required"`
	Scope     string `json:"scope,omitempty"`
}

type CompletionEvidenceDescriptor struct {
	Mode       string `json:"mode,omitempty"`
	Action     string `json:"action,omitempty"`
	TargetKind string `json:"targetKind,omitempty"`
}

type ToolResultContract struct {
	Schema            json.RawMessage          `json:"schema"`
	Effects           []ResourceEffectContract `json:"effects,omitempty"`
	EvidenceCondition *EvidenceCondition       `json:"evidenceCondition,omitempty"`
}

type EvidenceCondition struct {
	ResultField string          `json:"resultField"`
	Equals      json.RawMessage `json:"equals"`
}

type ResourceEffectContract struct {
	ObjectType     string                 `json:"objectType"`
	Effect         string                 `json:"effect"`
	ResultField    string                 `json:"resultField"`
	EffectIdentity ResourceEffectIdentity `json:"effectIdentity"`
	When           *EvidenceCondition     `json:"when,omitempty"`
}

type ResourceEffect struct {
	ObjectType  string `json:"objectType"`
	Effect      string `json:"effect"`
	ID          string `json:"id,omitempty"`
	Path        string `json:"path,omitempty"`
	URL         string `json:"url,omitempty"`
	Visibility  string `json:"visibility,omitempty"`
	Durability  string `json:"durability,omitempty"`
	Filename    string `json:"filename,omitempty"`
	ContentType string `json:"contentType,omitempty"`
	Summary     string `json:"summary,omitempty"`
}

type RegistryResponse struct {
	ProtocolIdentity
	LocalOnly          bool         `json:"localOnly"`
	RoutingCandidates  []string     `json:"routingCandidates"`
	DeviceCapabilities []Descriptor `json:"deviceCapabilities,omitempty"`
	Capabilities       []Descriptor `json:"capabilities,omitempty"`
}

type ToolInvokeRequest struct {
	ToolName             string              `json:"toolName"`
	Input                json.RawMessage     `json:"input"`
	IdempotencyKey       string              `json:"idempotencyKey,omitempty"`
	Context              ToolInvokeContext   `json:"context,omitempty"`
	Actor                ActorContext        `json:"actor,omitempty"`
	Transport            ToolInvokeTransport `json:"transport,omitempty"`
	ExecutionMode        string              `json:"executionMode"`
	RequiresUserPresence bool                `json:"requiresUserPresence"`
	PrivacyClass         string              `json:"privacyClass"`
	SessionID            string              `json:"sessionID"`
	ParentJobID          string              `json:"parentJobID,omitempty"`
	GrantID              string              `json:"grantID,omitempty"`
	ResourceScope        ResourceScope       `json:"resourceScope,omitempty"`
	TimeoutSecond        int                 `json:"timeoutSecond"`
}

type ToolInvokeTransport struct {
	WorkspaceFile *WorkspaceFile `json:"workspaceFile,omitempty"`
	OpenedFiles   []OpenedFile   `json:"openedFiles,omitempty"`
}

type RecordToolCall struct {
	Input     json.RawMessage      `json:"input"`
	Transport *ToolInvokeTransport `json:"transport,omitempty"`
}

type WorkspaceFile struct {
	WorkspacePath string `json:"workspacePath"`
	Filename      string `json:"filename,omitempty"`
	ContentBase64 string `json:"contentBase64"`
	SHA256        string `json:"sha256,omitempty"`
}

type OpenedFile struct {
	Path        string `json:"path"`
	Filename    string `json:"filename"`
	ContentType string `json:"contentType"`
	SizeBytes   int64  `json:"sizeBytes"`
	Address     string `json:"address"`
}

const (
	OrderedByRequester = "requester"
	OrderedByCompany   = "company"
	OrderedByHold      = "hold"
)

type ToolInvokeContext struct {
	RequesterPersonID       string `json:"requesterPersonID,omitempty"`
	RequesterEmail          string `json:"requesterEmail,omitempty"`
	RequesterName           string `json:"requesterName,omitempty"`
	RequesterPlatformUserID string `json:"requesterPlatformUserID,omitempty"`
	HoldID                  string `json:"holdID,omitempty"`
	DirectCallID            string `json:"directCallID,omitempty"`
	TaskRunID               string `json:"taskRunID,omitempty"`
	ConversationID          string `json:"conversationID,omitempty"`
	ConversationType        string `json:"conversationType,omitempty"`
	ChannelID               string `json:"channelID,omitempty"`
	ChannelName             string `json:"channelName,omitempty"`
	ReplyTargetID           string `json:"replyTargetID,omitempty"`
	Platform                string `json:"platform,omitempty"`
	ResponseLanguage        string `json:"responseLanguage,omitempty"`
	OrderedBy               string `json:"-"`
}

type DirectCallRedemption struct {
	DirectCallID      string          `json:"directCallID"`
	RequesterPersonID string          `json:"requesterPersonID"`
	ToolName          string          `json:"toolName"`
	ToolInput         json.RawMessage `json:"toolInput"`
}

type DirectCallRedeemed struct {
	OrderedBy string `json:"orderedBy"`
}

type ActorContext struct {
	PersonID    string   `json:"personID,omitempty"`
	Email       string   `json:"email,omitempty"`
	DisplayName string   `json:"displayName,omitempty"`
	Source      string   `json:"source,omitempty"`
	Scopes      []string `json:"scopes,omitempty"`
	IsAdmin     bool     `json:"isAdmin,omitempty"`
}

type ToolInvokeResponse struct {
	Provider        string           `json:"provider"`
	SelectedBackend string           `json:"selectedBackend"`
	ToolName        string           `json:"toolName"`
	Outcome         ToolOutcome      `json:"outcome,omitempty"`
	Effects         []ResourceEffect `json:"effects,omitempty"`
	Status          string           `json:"status,omitempty"`
	Content         string           `json:"content,omitempty"`
	IsError         bool             `json:"isError,omitempty"`
	Message         string           `json:"message,omitempty"`
	ErrorCode       string           `json:"errorCode,omitempty"`
	FailureStage    string           `json:"failureStage,omitempty"`
	Retryable       bool             `json:"retryable,omitempty"`
	SafeRetry       bool             `json:"safeRetry,omitempty"`
	Result          json.RawMessage  `json:"result"`
}

type ApprovalTarget struct {
	InputField string          `json:"inputField,omitempty"`
	ID         string          `json:"id,omitempty"`
	IDs        []string        `json:"ids,omitempty"`
	Title      string          `json:"title,omitempty"`
	Address    string          `json:"address,omitempty"`
	StartsAt   string          `json:"startsAt,omitempty"`
	Preview    string          `json:"preview,omitempty"`
	Facts      json.RawMessage `json:"facts,omitempty"`
	Detail     string          `json:"detail,omitempty"`
	HandoffID  string          `json:"handoffID,omitempty"`
}

type ResourceScope struct {
	Kind  string `json:"kind,omitempty"`
	Value string `json:"value,omitempty"`
}

type DenialResult struct {
	Status              string          `json:"status"`
	Code                string          `json:"code"`
	JobID               string          `json:"jobID"`
	ToolName            string          `json:"toolName"`
	ResourceScope       ResourceScope   `json:"resourceScope,omitempty"`
	UserReason          string          `json:"userReason,omitempty"`
	SuggestedConstraint string          `json:"suggestedConstraint,omitempty"`
	Recovery            *RecoveryAction `json:"recovery,omitempty"`
}

type RecoveryAction struct {
	Kind           string `json:"kind"`
	Delivery       string `json:"delivery"`
	DownloadURL    string `json:"downloadURL,omitempty"`
	ConnectCommand string `json:"connectCommand,omitempty"`
	PlatformUserID string `json:"platformUserID,omitempty"`
}

type RecoveryHint struct {
	Action        string   `json:"action,omitempty"`
	ToolNames     []string `json:"toolNames,omitempty"`
	Reason        string   `json:"reason,omitempty"`
	Preconditions []string `json:"preconditions,omitempty"`
}

func RoutingCandidates() []string {
	return []string{ExecutionModeDevice, ExecutionModeRemote}
}
