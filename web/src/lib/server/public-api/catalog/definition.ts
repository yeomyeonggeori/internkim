import { z } from 'zod';

import {
  CapabilityAnsweredBy,
  CapabilityAvailabilityState,
  CapabilityEstimatedLatency,
  CapabilityModelVisibility,
  CapabilitySideEffect,
  capabilityDescriptorSchema,
  capabilityIdempotencySchema,
  jsonValueSchema,
  resourceEffectContractSchema,
} from './protocol';
import { toolInvokeOutcomes } from './contract';
import { capabilityNamespaceSummaries, type CapabilityNamespace } from './namespaces';

export enum ResourceMutationEffect {
  Created = 'created',
  Sent = 'sent',
  Updated = 'updated',
  Previewed = 'previewed',
  Published = 'published',
  Deleted = 'deleted',
  Archived = 'archived',
}

export const defaultToolTimeoutSecond = 300;

export type ApprovalOverride = {
  required: boolean;
  because: string;
};

const effectsTheRequesterApproves: ReadonlySet<CapabilitySideEffect> = new Set([
  CapabilitySideEffect.ExternalSend,
  CapabilitySideEffect.Destructive,
]);

export function approvalByEffect(sideEffect: CapabilitySideEffect): boolean {
  return effectsTheRequesterApproves.has(sideEffect);
}

export type ApprovalDeclaration = {
  name: string;
  sideEffect: CapabilitySideEffect;
  approval?: ApprovalOverride;
};

export function requiresApproval(declaration: ApprovalDeclaration): boolean {
  const byEffect = approvalByEffect(declaration.sideEffect);
  if (!declaration.approval) return byEffect;
  if (declaration.approval.required === byEffect) {
    throw new Error(`${declaration.name} overrides its approval with what its ${declaration.sideEffect} effect already decides; remove the override`);
  }
  if (!declaration.approval.because.trim()) {
    throw new Error(`${declaration.name} overrides its approval without saying why`);
  }
  return declaration.approval.required;
}

export type CapabilityResultDefinition = {
  schema: z.ZodType;
  effects: Array<z.infer<typeof resourceEffectContractSchema>>;
  evidenceCondition?: {
    resultField: string;
    equals: z.infer<typeof jsonValueSchema>;
  };
};

type CapabilityToolCommonDefinition = {
  name: string;
  namespace: CapabilityNamespace;
  answeredBy: CapabilityAnsweredBy;
  privacyClass: string;
  policyResource: string;
  description: string;
  version: string;
  estimatedLatency: CapabilityEstimatedLatency;
  timeoutSecond?: number;
  sideEffect: CapabilitySideEffect;
  idempotency?: z.infer<typeof capabilityIdempotencySchema>;
  approval?: ApprovalOverride;
  approvalQuotedField?: string;
  isBroughtByEveryHarness?: boolean;
  requiresUserPresence?: boolean;
  worksOffline?: boolean;
  recallSource?: boolean;
  completionEvidence?: {
    mode: string;
    action: string;
    targetKind: string;
  };
};

export type ContractedCapabilityToolDefinition = CapabilityToolCommonDefinition & {
  modelVisibility?: CapabilityModelVisibility;
  inputSchema: z.ZodType;
  inputIntentSchema?: z.ZodType;
  result: CapabilityResultDefinition;
};

export type UncontractedCapabilityToolDefinition = CapabilityToolCommonDefinition & {
  modelVisibility: CapabilityModelVisibility.Hidden;
  inputSchema: z.ZodType;
  inputIntentSchema?: never;
  result?: never;
};

export type CapabilityToolDefinition =
  | ContractedCapabilityToolDefinition
  | UncontractedCapabilityToolDefinition;

export type CapabilityToolCatalog = {
  protocolVersion: string;
  tools: Array<z.infer<typeof capabilityDescriptorSchema>>;
};

export const toolInvokeOutputSchema = z.strictObject({
  content: z.string().optional(),
  effects: z.array(z.strictObject({
    contentType: z.string().optional(),
    durability: z.string().optional(),
    effect: z.string(),
    filename: z.string().optional(),
    id: z.string().optional(),
    objectType: z.string(),
    path: z.string().optional(),
    summary: z.string().optional(),
    url: z.string().optional(),
    visibility: z.string().optional(),
  })).optional(),
  errorCode: z.string().optional(),
  failureStage: z.string().optional(),
  isError: z.boolean().optional(),
  message: z.string().optional(),
  outcome: z.enum(toolInvokeOutcomes).optional(),
  provider: z.string(),
  result: z.unknown(),
  retryable: z.boolean().optional(),
  safeRetry: z.boolean().optional(),
  selectedBackend: z.string(),
  status: z.string().optional(),
  toolName: z.string(),
});

export function buildCapabilityCatalog(
  protocolVersion: string,
  definitions: CapabilityToolDefinition[],
): CapabilityToolCatalog {
  return { protocolVersion, tools: definitions.map(buildCapabilityDescriptor) };
}

export function buildCapabilityDescriptor(
  definition: CapabilityToolDefinition,
): z.infer<typeof capabilityDescriptorSchema> {
  const modelVisibility = definition.modelVisibility ?? CapabilityModelVisibility.Visible;
  const outputSchema = z.toJSONSchema(definition.result?.schema ?? toolInvokeOutputSchema);
  return capabilityDescriptorSchema.parse({
    name: definition.name,
    canonicalName: definition.name,
    namespace: definition.namespace,
    namespaceSummary: capabilityNamespaceSummaries[definition.namespace],
    answeredBy: definition.answeredBy,
    modelName: definition.name,
    modelVisibility,
    modelVisible: modelVisibility === CapabilityModelVisibility.Visible,
    description: definition.description,
    version: definition.version,
    privacyClass: definition.privacyClass,
    estimatedLatency: definition.estimatedLatency,
    timeoutSecond: definition.timeoutSecond ?? defaultToolTimeoutSecond,
    requiresUserPresence: definition.requiresUserPresence ?? false,
    worksOffline: definition.worksOffline ?? false,
    recallSource: definition.recallSource,
    inputSchema: z.toJSONSchema(definition.inputSchema),
    inputIntentSchema: definition.inputIntentSchema === undefined
      ? undefined
      : z.toJSONSchema(definition.inputIntentSchema),
    outputSchema,
    inputSchemaStrict: true,
    outputSchemaStrict: true,
    resultContract: definition.result === undefined
      ? undefined
      : {
        schema: outputSchema,
        effects: definition.result.effects,
        evidenceCondition: definition.result.evidenceCondition,
      },
    policyResource: definition.policyResource,
    sideEffectClass: definition.sideEffect,
    sideEffect: definition.sideEffect,
    requiresApproval: requiresApproval(definition) || undefined,
    approvalQuotedField: definition.approvalQuotedField,
    isBroughtByEveryHarness: definition.isBroughtByEveryHarness,
    completionEvidence: definition.completionEvidence,
    availability: { state: CapabilityAvailabilityState.Available },
    idempotency: definition.idempotency ?? { supported: false, required: false, scope: 'operation' },
  });
}
