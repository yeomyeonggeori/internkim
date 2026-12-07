import { z } from 'zod';

import {
  CapabilityAnsweredBy,
  CapabilityEstimatedLatency,
  CapabilitySideEffect,
  ResourceEffectIdentity,
} from './protocol';
import { ResourceMutationEffect, type ApprovalOverride, type CapabilityToolDefinition } from './definition';
import { modelRulePatternMaximumLength } from '$lib/model-rules/model-rule-pattern';
import {
  ModelRuleAction,
  ModelRuleMatcher,
  modelRuleDescriptionMaximumLength,
  modelRuleNameMaximumLength,
} from '$lib/model-rules/model-rule';

export { ModelRuleAction, ModelRuleMatcher };

const changesWhatEveryConversationSends: ApprovalOverride = {
  required: true,
  because: 'It changes what every conversation in the company sends to a model provider.',
};

const ruleHintSchema = z.string().trim().min(1).describe(
  'The model rule: its ruleID from a company_model_rule_list result, or its exact current name. Never invent an id.',
);

const nameSchema = z.string().trim().min(1).max(modelRuleNameMaximumLength).describe(
  "What the rule is called, e.g. 'project codes'. Unique within the company.",
);

const patternSchema = z.string().min(1).max(modelRulePatternMaximumLength).describe(
  'A regex rule only: the regular expression whose every match is masked. It must compile in JavaScript with the u flag and use nothing RE2 lacks: no lookahead or lookbehind, no backreference, no inline flag group such as (?i); write [Aa] for a case-insensitive letter.',
);

const descriptionSchema = z.string().trim().min(1).max(modelRuleDescriptionMaximumLength).describe(
  "A jev rule only: what a message must not carry, in plain words the decision model judges against, e.g. 'an unannounced contract amount'.",
);

const actionSchema = z.enum(ModelRuleAction).describe(
  'mask for a regex rule, which is the only action it takes. block or log for a jev rule: block keeps a message that carries it from the agent, log only records how likely it was.',
);

export const companyModelRuleListInputSchema = z.strictObject({});

export const companyModelRuleAddInputSchema = z.strictObject({
  name: nameSchema,
  matcher: z.enum(ModelRuleMatcher).describe('regex to mask what a pattern matches, jev to have the decision model judge each incoming message against a description.'),
  pattern: patternSchema.optional(),
  description: descriptionSchema.optional(),
  action: actionSchema.describe('mask for a regex rule, and it may be omitted there. block or log for a jev rule, where it is required: block keeps a message that carries it from the agent, log only records how likely it was.').optional(),
});

export const companyModelRuleAddInputIntentSchema = companyModelRuleAddInputSchema.partial();

export const companyModelRuleUpdateInputSchema = z.strictObject({
  ruleHint: ruleHintSchema,
  name: nameSchema.describe('What the rule should be called. Omit to keep its name.').optional(),
  pattern: patternSchema.describe('A regex rule only: the regular expression that replaces its pattern, under the same limits as company_model_rule_add. Omit to keep it.').optional(),
  description: descriptionSchema.describe('A jev rule only: the description that replaces its own. Omit to keep it.').optional(),
  action: actionSchema.describe('A jev rule only: block or log. Omit to keep it. A regex rule always masks.').optional(),
});

export const companyModelRuleUpdateInputIntentSchema = companyModelRuleUpdateInputSchema.omit({ ruleHint: true });

export const companyModelRuleDeleteInputSchema = z.strictObject({
  ruleHint: ruleHintSchema,
});

export const companyModelRuleDeleteInputIntentSchema = z.strictObject({});

export const companyModelRuleResultSchema = z.strictObject({
  ruleID: z.string(),
  name: z.string(),
  matcher: z.enum(ModelRuleMatcher),
  pattern: z.string().nullable(),
  description: z.string().nullable(),
  action: z.enum(ModelRuleAction),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const companyModelRuleListResultSchema = z.strictObject({
  count: z.number().int(),
  rules: z.array(companyModelRuleResultSchema),
});

const whatAModelRuleIs = 'A model rule says what must not reach a model provider. A regex rule masks every match of its pattern as a token before the host calls a model and puts the original back in the answer. A jev rule carries a description the decision model judges each incoming message against, and either blocks a message that carries it from the agent or only logs how likely it was.';

export const modelRuleToolDefinitions: CapabilityToolDefinition[] = [
  {
    name: 'company_model_rule_list',
    namespace: 'company',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'workspace_company',
    policyResource: 'tool:company_model_rule_list',
    description: `List the company's model rules by name. ${whatAModelRuleIs} Only an administrator reads them.`,
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Low,
    inputSchema: companyModelRuleListInputSchema,
    result: { schema: companyModelRuleListResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Read,
  },
  {
    name: 'company_model_rule_add',
    namespace: 'company',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'workspace_company',
    policyResource: 'tool:company_model_rule_add',
    description: `Add a model rule to the company. ${whatAModelRuleIs} A regex rule takes a pattern and masks; a jev rule takes a description and an action, block or log. Only an administrator adds one.`,
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Low,
    inputSchema: companyModelRuleAddInputSchema,
    inputIntentSchema: companyModelRuleAddInputIntentSchema,
    result: { schema: companyModelRuleResultSchema, effects: [{ objectType: 'company_model_rule', effect: ResourceMutationEffect.Created, resultField: 'ruleID', effectIdentity: ResourceEffectIdentity.ID }] },
    sideEffect: CapabilitySideEffect.WorkspaceWrite,
    approval: changesWhatEveryConversationSends,
    completionEvidence: { mode: 'success', action: 'write_company', targetKind: 'company' },
  },
  {
    name: 'company_model_rule_update',
    namespace: 'company',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'workspace_company',
    policyResource: 'tool:company_model_rule_update',
    description: `Change one of the company's model rules: its name, its pattern or description, or a jev rule's action. Only the fields the call names change, and a rule keeps its kind: a regex rule stays one that masks, a jev rule stays one that blocks or logs. Only an administrator changes one.`,
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Low,
    inputSchema: companyModelRuleUpdateInputSchema,
    inputIntentSchema: companyModelRuleUpdateInputIntentSchema,
    result: { schema: companyModelRuleResultSchema, effects: [{ objectType: 'company_model_rule', effect: ResourceMutationEffect.Updated, resultField: 'ruleID', effectIdentity: ResourceEffectIdentity.ID }] },
    sideEffect: CapabilitySideEffect.WorkspaceWrite,
    approval: changesWhatEveryConversationSends,
    completionEvidence: { mode: 'success', action: 'write_company', targetKind: 'company' },
  },
  {
    name: 'company_model_rule_delete',
    namespace: 'company',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'workspace_company',
    policyResource: 'tool:company_model_rule_delete',
    description: 'Delete one of the company\'s model rules, so what it masked or blocked reaches the model provider again. Only an administrator deletes one.',
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Low,
    inputSchema: companyModelRuleDeleteInputSchema,
    inputIntentSchema: companyModelRuleDeleteInputIntentSchema,
    result: { schema: companyModelRuleResultSchema, effects: [{ objectType: 'company_model_rule', effect: ResourceMutationEffect.Deleted, resultField: 'ruleID', effectIdentity: ResourceEffectIdentity.ID }] },
    sideEffect: CapabilitySideEffect.Destructive,
  },
];

export type CompanyModelRuleAddInput = z.infer<typeof companyModelRuleAddInputSchema>;
export type CompanyModelRuleUpdateInput = z.infer<typeof companyModelRuleUpdateInputSchema>;
export type CompanyModelRuleDeleteInput = z.infer<typeof companyModelRuleDeleteInputSchema>;
export type CompanyModelRuleResult = z.infer<typeof companyModelRuleResultSchema>;
export type CompanyModelRuleListResult = z.infer<typeof companyModelRuleListResultSchema>;
