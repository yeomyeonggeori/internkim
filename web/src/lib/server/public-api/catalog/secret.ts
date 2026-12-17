import { z } from 'zod';

import {
  CapabilityAnsweredBy,
  CapabilityEstimatedLatency,
  CapabilityModelVisibility,
  CapabilitySideEffect,
  ResourceEffectIdentity,
} from './protocol';
import { ResourceMutationEffect, type CapabilityToolDefinition } from './definition';
import { boxKeySchema, sealedSecretSchema } from '$lib/company/box';
import {
  SecretBindingKind,
  SecretOwner,
  secretBindingTargetMaximumLength,
  secretFieldLabelMaximumLength,
  secretFieldsMaximumCount,
  secretNameMaximumLength,
  secretPurposeMaximumLength,
  secretValueMaximumLength,
} from '$lib/secret/secret';

export { SecretBindingKind, SecretOwner };

const whatASecretIs = "A secret is a password, an API key or another value the requester enters on a page of their own, sealed in their browser to the company key, so neither the model nor this conversation ever holds it. It is bound to the one place it may be used, and belongs to the requester alone, or to the company when an administrator keeps one the company holds rather than any one person.";

const nameSchema = z.string().trim().min(1).max(secretNameMaximumLength).describe(
  "What the secret is called, short and unique among its owner's secrets, e.g. 'github' or 'naver mail'. Entering a secret by a name already kept replaces it.",
);

const ownerSchema = z.enum(SecretOwner).describe(
  "Whose secret it is. requester, the default: the requester's own, which nobody else reads. company: the company's, which only an administrator may enter, list or delete, for a credential the company holds rather than any one person.",
);

const purposeSchema = z.string().trim().min(1).max(secretPurposeMaximumLength).describe(
  "What the requester enters it for, in a few plain words of their language, because they read it on the page, such as 'the GitHub sign-in'.",
);

const bindingKindSchema = z.enum(SecretBindingKind).describe(
  "Where the secret may be used. origin: a website, by its address. app: a desktop app, by the name list-apps gives it. host: a server reached over the network, such as a mail server.",
);

const bindingTargetSchema = z.string().trim().min(1).max(secretBindingTargetMaximumLength).describe(
  "The one place of that kind it is bound to: for origin the site's address such as https://github.com, for app the app's name, for host the server's name with its port, such as imap.example.com:993.",
);

const fieldLabelSchema = z.string().trim().min(1).max(secretFieldLabelMaximumLength);

const secretHintSchema = z.string().trim().min(1).describe(
  'The secret, by its exact name from a secret_list result. Never invent a name.',
);

export const secretRequestInputSchema = z.strictObject({
  owner: ownerSchema.optional(),
  name: nameSchema,
  purpose: purposeSchema,
  bindingKind: bindingKindSchema,
  bindingTarget: bindingTargetSchema,
  plainFields: z.array(fieldLabelSchema).max(secretFieldsMaximumCount).describe(
    "Labels of the fields kept readable, which you may see afterwards, such as ['username'], in the requester's language. Omit when there are none.",
  ).optional(),
  secretFields: z.array(fieldLabelSchema).min(1).max(secretFieldsMaximumCount).describe(
    "Labels of the fields withheld, which nobody here ever reads back, such as ['password'] or ['API key'], in the requester's language.",
  ),
  handoff: z.string().describe('Leave unset. The runtime sets it once the requester has had the page.').optional(),
});

export const secretRequestInputIntentSchema = secretRequestInputSchema.omit({ handoff: true }).partial();

export const handoffEndings = ['done', 'abandoned', 'expired'] as const;

export const secretRequestResultSchema = z.strictObject({
  ended: z.enum(handoffEndings).describe(
    'done: the requester entered and kept the secret. abandoned: they closed the page without keeping it. expired: nobody answered in time.',
  ),
  name: z.string().describe('The name the secret is kept under.'),
});

const plainValueSchema = z.strictObject({
  label: fieldLabelSchema,
  value: z.string().min(1).max(secretValueMaximumLength),
});

const sealedValueSchema = z.strictObject({
  label: fieldLabelSchema,
  sealed: sealedSecretSchema,
});

export const secretAddInputSchema = z.strictObject({
  owner: ownerSchema.optional(),
  name: nameSchema,
  purpose: purposeSchema,
  bindingKind: bindingKindSchema,
  bindingTarget: bindingTargetSchema,
  plainFields: z.array(plainValueSchema).max(secretFieldsMaximumCount),
  secretFields: z.array(sealedValueSchema).min(1).max(secretFieldsMaximumCount),
});

export const secretSealingKeyGetInputSchema = z.strictObject({});

export const secretSealingKeyResultSchema = z.strictObject({
  companyID: z.string(),
  memberID: z.string(),
  sealingKey: boxKeySchema.describe("The public half of the company key, which a new secret is sealed to. A seal names the member who owns the secret, or the company in the member's place when the company owns it."),
});

export const secretListInputSchema = z.strictObject({});

export const secretDeleteInputSchema = z.strictObject({
  secretHint: secretHintSchema,
  owner: ownerSchema.describe('Whose secret it is, from the secret_list result. Needed only when the requester and the company each keep one by that name.').optional(),
});

export const secretDeleteInputIntentSchema = z.strictObject({});

export const secretResultSchema = z.strictObject({
  owner: z.enum(SecretOwner).describe("requester: the requester's own. company: the company's, listed only to an administrator."),
  name: z.string(),
  purpose: z.string(),
  bindingKind: z.enum(SecretBindingKind),
  bindingTarget: z.string(),
  plainFields: z.array(z.strictObject({ label: z.string(), value: z.string() })).describe('The readable fields with their values.'),
  secretFields: z.array(z.string()).describe('The labels of the withheld fields; their values are never answered.'),
  keptAt: z.string(),
});

export const secretListResultSchema = z.strictObject({
  count: z.number().int(),
  secrets: z.array(secretResultSchema),
});

export const secretToolDefinitions: CapabilityToolDefinition[] = [
  {
    name: 'secret_request',
    namespace: 'secret',
    answeredBy: CapabilityAnsweredBy.Local,
    privacyClass: 'requester_secret',
    policyResource: 'tool:secret_request',
    description: `Request a secret from the requester: a password, an API key or an account the work needs. ${whatASecretIs} The requester gets a page that shows what it is for and where it will be used, and enters it there; never ask for it in the conversation, and if they paste one here anyway, request it this way and suggest they change it. The call waits while they have the page and answers how it ended.`,
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Interactive,
    requiresUserPresence: true,
    inputSchema: secretRequestInputSchema,
    inputIntentSchema: secretRequestInputIntentSchema,
    result: { schema: secretRequestResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Connect,
  },
  {
    name: 'secret_sealing_key_get',
    namespace: 'secret',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'requester_secret',
    policyResource: 'tool:secret_sealing_key_get',
    description: "The sealing key a new secret of the requester's is sealed to: the public half of the company key, with the company and member the seal names.",
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Low,
    modelVisibility: CapabilityModelVisibility.Hidden,
    inputSchema: secretSealingKeyGetInputSchema,
    result: { schema: secretSealingKeyResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Read,
  },
  {
    name: 'secret_add',
    namespace: 'secret',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'requester_secret',
    policyResource: 'tool:secret_add',
    description: `Add a secret the requester entered, with its withheld fields already sealed to the company key in their browser. ${whatASecretIs} A secret by the same name is replaced.`,
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Low,
    modelVisibility: CapabilityModelVisibility.Hidden,
    inputSchema: secretAddInputSchema,
    result: { schema: secretResultSchema, effects: [{ objectType: 'secret', effect: ResourceMutationEffect.Created, resultField: 'name', effectIdentity: ResourceEffectIdentity.ID }] },
    sideEffect: CapabilitySideEffect.WorkspaceWrite,
  },
  {
    name: 'secret_list',
    namespace: 'secret',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'requester_secret',
    policyResource: 'tool:secret_list',
    description: `List the requester's secrets by name, and to an administrator the company's as well: what each is for, where it is bound, its readable fields with their values, and the labels of its withheld ones. ${whatASecretIs}`,
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Low,
    inputSchema: secretListInputSchema,
    result: { schema: secretListResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Read,
  },
  {
    name: 'secret_delete',
    namespace: 'secret',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'requester_secret',
    policyResource: 'tool:secret_delete',
    description: "Delete one of the requester's secrets, or as an administrator one of the company's, so nothing here can use it again.",
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Low,
    inputSchema: secretDeleteInputSchema,
    inputIntentSchema: secretDeleteInputIntentSchema,
    result: { schema: secretResultSchema, effects: [{ objectType: 'secret', effect: ResourceMutationEffect.Deleted, resultField: 'name', effectIdentity: ResourceEffectIdentity.ID }] },
    sideEffect: CapabilitySideEffect.Destructive,
  },
];

export type SecretAddInput = z.infer<typeof secretAddInputSchema>;
export type SecretDeleteInput = z.infer<typeof secretDeleteInputSchema>;
export type SecretResult = z.infer<typeof secretResultSchema>;
export type SecretListResult = z.infer<typeof secretListResultSchema>;
export type SecretSealingKeyResult = z.infer<typeof secretSealingKeyResultSchema>;
