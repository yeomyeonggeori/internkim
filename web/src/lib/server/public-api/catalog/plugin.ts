import { z } from 'zod';

import {
  CapabilityAnsweredBy,
  CapabilityEstimatedLatency,
  CapabilityModelVisibility,
  CapabilitySideEffect,
  ResourceEffectIdentity,
} from './protocol';
import { ResourceMutationEffect, type CapabilityToolDefinition } from './definition';

export enum PluginClientSource {
  MetadataDocument = 'metadata_document',
  Registered = 'registered',
  Entered = 'entered',
}

const whatAPluginIs = "A plugin is a repository an administrator installed at one commit: skills the agent can follow, and external tool servers whose tools an administrator accepted one by one.";

const pluginHintSchema = z.string().trim().min(1).describe(
  'The plugin: its pluginID from a plugin_list result, or its exact name. Never invent an id.',
);

const pluginServerAuthorizationSchema = z.strictObject({
  issuer: z.string().min(1),
  authorizationEndpoint: z.string().min(1),
  tokenEndpoint: z.string().min(1),
  revocationEndpoint: z.string().min(1).optional(),
  clientSource: z.enum(PluginClientSource).describe(
    "How this company's client at the authorization server came to be: metadata_document, the server reads the company's client metadata document; registered, the server registered one on request; entered, the server provides none, so a sign-in goes through the one an administrator entered or else the one internkim shares with every company.",
  ),
});

export const pluginServerSchema = z.strictObject({
  name: z.string().trim().min(1).describe("The server's name in the plugin's mcp.json, which prefixes each of its tools."),
  url: z.string().min(1),
  scopes: z.array(z.string().min(1)).describe('The scopes a person grants when they connect to it.'),
  authorizationParameters: z.array(z.strictObject({ name: z.string().min(1), value: z.string() })).describe(
    "The parameters its authorization server needs in the address a person is sent to, beyond the standard ones, as the plugin's mcp.json names them, such as access_type. Omitted when there are none.",
  ).optional(),
  authorization: pluginServerAuthorizationSchema.describe('Where a person connects to it. Omitted for a server that asks for no sign-in.').optional(),
});

export const pluginAcceptedToolSchema = z.strictObject({
  server: z.string().trim().min(1),
  tool: z.string().trim().min(1).describe('The name the server itself gives the tool.'),
  descriptorJSON: z.string().min(1).describe('The capability descriptor generated for the tool when it was accepted, as a JSON object in text.'),
  originalInputSchemaJSON: z.string().min(1).describe('The input schema exactly as the server listed it, before any adaptation, as a JSON object in text.'),
  forcedApproval: z.boolean().describe('An administrator made every call of it ask first.'),
});

export const pluginSetInputSchema = z.strictObject({
  name: z.string().trim().min(1).describe("The plugin's name from its plugin.json. A plugin by the same name is replaced."),
  version: z.string().trim().min(1).describe("The version its plugin.json gives, when it gives one.").optional(),
  repository: z.string().trim().min(1).describe('Where the plugin was fetched from.'),
  commit: z.string().trim().min(1).describe('The full commit hash it was read at.'),
  path: z.string().describe('The directory inside the repository that holds the plugin, without a leading or trailing slash. Omit for its root.').optional(),
  servers: z.array(pluginServerSchema),
  acceptedTools: z.array(pluginAcceptedToolSchema),
  skills: z.array(z.string().trim().min(1)).describe("The names of the plugin's skills."),
});

const externalToolNamesSchema = z.array(z.string().trim().min(1));

const acceptedToolsSchema = externalToolNamesSchema.describe(
  "The external tools to accept, each named <server>__<tool> as the plugin's servers list it. Omit to accept the tools the plugin's own skills name, or every tool its servers list when they name none. Name tools here only when the administrator asked for fewer or more; a tool left out stays unreachable.",
);

const forcedApprovalToolsSchema = externalToolNamesSchema.describe(
  "Accepted tools the administrator wants to ask first even though their server marks them read-only. Every other accepted tool asks first already. Omit when there are none.",
);

export const pluginAddInputSchema = z.strictObject({
  pluginHint: z.string().trim().min(1).describe("The plugin to install as the administrator named it: its exact name or display name from plugin_directory_list. Never a repository address.").optional(),
  repository: z.string().trim().min(1).describe("The https address of the git repository that holds the plugin, exactly as the administrator gave it. Omit to install from the company's directory by pluginHint.").optional(),
  commit: z.string().trim().min(1).describe('A full commit hash to install the plugin at, only when the administrator or the repository gave one. Never invent one; name a branch or tag in reference instead.').optional(),
  reference: z.string().trim().min(1).describe("The branch or tag to install the plugin from, such as main or v1.2.0. Omit commit and reference for the repository's default branch.").optional(),
  path: z.string().trim().min(1).describe('The directory inside the repository that holds the plugin, without a leading or trailing slash, when the repository keeps several. Omit for its root, or with pluginHint, which finds it.').optional(),
  acceptedTools: acceptedToolsSchema.optional(),
  forcedApprovalTools: forcedApprovalToolsSchema.optional(),
});

export const pluginAddInputIntentSchema = pluginAddInputSchema.partial();

export const pluginUpdateInputSchema = z.strictObject({
  pluginHint: pluginHintSchema,
  commit: z.string().trim().min(1).describe('A full commit hash to move the plugin to, only when the administrator or the repository gave one. Never invent one.').optional(),
  reference: z.string().trim().min(1).describe('A branch or tag to move the plugin to, or HEAD for the default branch of the repository it was installed from. Omit commit and reference to stay at the commit it is installed at.').optional(),
  acceptedTools: acceptedToolsSchema.describe(
    "Every external tool to accept from now on, each named <server>__<tool>: the ones already accepted that should stay, and any to add. A tool left out is no longer offered. Omit to keep the tools accepted now and add any the plugin's skills name at the new commit.",
  ).optional(),
  forcedApprovalTools: forcedApprovalToolsSchema.describe(
    "Accepted tools to ask first even though their server marks them read-only. Omit to keep the ones that ask first now.",
  ).optional(),
});

export const pluginUpdateInputIntentSchema = z.strictObject({});

export const pluginListInputSchema = z.strictObject({});

export const pluginDeleteInputSchema = z.strictObject({
  pluginHint: pluginHintSchema,
});

export const pluginDeleteInputIntentSchema = z.strictObject({});

export const pluginResultSchema = z.strictObject({
  pluginID: z.string(),
  name: z.string(),
  version: z.string().nullable(),
  repository: z.string(),
  commit: z.string(),
  path: z.string().describe('The directory inside the repository that holds the plugin, empty for its root.'),
  servers: z.array(z.strictObject({ name: z.string(), url: z.string(), scopes: z.array(z.string()) })),
  acceptedTools: z.array(z.strictObject({ server: z.string(), tool: z.string(), forcedApproval: z.boolean() })).describe(
    'The tools an administrator accepted, each called by its server and tool joined as <server>__<tool>.',
  ),
  skills: z.array(z.string()),
  installedBy: z.string().nullable().describe('The personID of the administrator who installed it, null once they are gone.'),
  installedAt: z.string(),
});

const pluginInstalledResultSchema = pluginResultSchema.extend({
  toolsNotAccepted: z.array(z.strictObject({
    name: z.string().describe('<server>__<tool>'),
    sideEffectClass: z.string().describe('read never asks first; every other class always does.'),
  })).describe("The tools the plugin's servers list that were not accepted, which plugin_update can accept."),
  clientMissing: z.array(z.strictObject({
    server: z.string(),
    tokenEndpointHost: z.string().describe("The host the company's OAuth client is bound to, with no port."),
    redirectURI: z.string().describe('The address the client must allow people to be sent back to after they consent.'),
  })).describe("client_missing: servers whose authorization server offers no way for the company's computer to provision a client and for which the company holds none yet. An administrator enters one as a company secret bound to the host, as its setupSkill says."),
  setupSkill: z.string().describe("The skill an administrator follows next, by the name skill_search fetches it by, <plugin>:<skill>. Fetch it and follow it in this conversation before answering. Omitted when the plugin names none.").optional(),
});

export const pluginServerGetInputSchema = z.strictObject({
  server: z.string().trim().min(1).describe("The exact name of a server an installed plugin reaches, the prefix of each of its tools."),
});

export const pluginServerGetResultSchema = z.strictObject({
  plugin: z.string().describe('The name of the plugin that reaches the server.'),
  server: pluginServerSchema,
  acceptedTools: z.array(z.strictObject({
    tool: z.string().describe('The name the server itself gives the tool.'),
    descriptorJSON: z.string().describe('The capability descriptor generated for the tool when it was accepted, as a JSON object in text.'),
    forcedApproval: z.boolean().describe('An administrator made every call of it ask first.'),
  })).describe("The server's tools an administrator accepted."),
});

export const pluginDirectoryListInputSchema = z.strictObject({
  repository: z.string().trim().min(1).describe("The https address of another directory's git repository, exactly as the person gave it. Omit for the company's own directory.").optional(),
});

export const pluginDirectoryListResultSchema = z.strictObject({
  repository: z.string().describe('The directory read.'),
  commit: z.string().describe("The commit of its default branch the listing was read at."),
  count: z.number().int(),
  plugins: z.array(z.strictObject({
    name: z.string().describe('The name plugin_add installs it by.'),
    displayName: z.string().nullable(),
    description: z.string().nullable(),
    version: z.string(),
    path: z.string().describe('The directory inside the repository that holds the plugin.'),
    installedVersion: z.string().nullable().describe('The version the company installed, null when it has none.'),
  })),
});

export const pluginListResultSchema = z.strictObject({
  count: z.number().int(),
  plugins: z.array(pluginResultSchema),
});

export const pluginToolDefinitions: CapabilityToolDefinition[] = [
  {
    name: 'plugin_set',
    namespace: 'plugin',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'workspace_company',
    policyResource: 'tool:plugin_set',
    description: `Keep a plugin an administrator approved installing: its repository, commit and directory, its external servers, each accepted tool with the descriptor generated for it and the schema it was copied from, and its skills. ${whatAPluginIs} A plugin by the same name is replaced. Only an administrator keeps one.`,
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Low,
    modelVisibility: CapabilityModelVisibility.Hidden,
    inputSchema: pluginSetInputSchema,
    result: { schema: pluginResultSchema, effects: [{ objectType: 'plugin', effect: ResourceMutationEffect.Created, resultField: 'pluginID', effectIdentity: ResourceEffectIdentity.ID }] },
    sideEffect: CapabilitySideEffect.WorkspaceWrite,
  },
  {
    name: 'plugin_add',
    namespace: 'plugin',
    answeredBy: CapabilityAnsweredBy.Company,
    privacyClass: 'workspace_company',
    policyResource: 'tool:plugin_add',
    description: `Install a plugin, one the company's directory offers named by pluginHint or one at a git repository the administrator gave, at one commit: the one given, or the one a branch or tag points to when the administrator is asked. ${whatAPluginIs} The company's computer fetches it without running anything, reads its servers and the tools they list, and the administrator is asked first with the review: each server, the scopes a person grants it, each tool with whether it asks first, every change made to a tool's schema, and the skills. Only an administrator installs one. Each server whose authorization server offers no client is named under clientMissing. When the answer names a setupSkill, follow it.`,
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.High,
    inputSchema: pluginAddInputSchema,
    inputIntentSchema: pluginAddInputIntentSchema,
    result: { schema: pluginInstalledResultSchema, effects: [{ objectType: 'plugin', effect: ResourceMutationEffect.Created, resultField: 'pluginID', effectIdentity: ResourceEffectIdentity.ID }] },
    sideEffect: CapabilitySideEffect.WorkspaceWrite,
    approval: { required: true, because: "It gives the agent another publisher's tools and skills, and every requester's call to those tools reaches the publisher's servers." },
  },
  {
    name: 'plugin_update',
    namespace: 'plugin',
    answeredBy: CapabilityAnsweredBy.Company,
    privacyClass: 'workspace_company',
    policyResource: 'tool:plugin_update',
    description: `Change which external tools an installed plugin offers, or move it to another commit of its repository, given or named by a branch or tag. ${whatAPluginIs} The plugin is read again at that commit and the administrator is asked first with the same review plugin_add gives. Only an administrator changes one. When the answer names a setupSkill, follow it.`,
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.High,
    inputSchema: pluginUpdateInputSchema,
    inputIntentSchema: pluginUpdateInputIntentSchema,
    result: { schema: pluginInstalledResultSchema, effects: [{ objectType: 'plugin', effect: ResourceMutationEffect.Updated, resultField: 'pluginID', effectIdentity: ResourceEffectIdentity.ID }] },
    sideEffect: CapabilitySideEffect.WorkspaceWrite,
    approval: { required: true, because: "It changes which of another publisher's tools the agent reaches, and moves its skills to the code at another commit." },
  },
  {
    name: 'plugin_list',
    namespace: 'plugin',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'workspace_company',
    policyResource: 'tool:plugin_list',
    description: `List the plugins the company installed: each one's repository and commit, the external servers it reaches with the scopes a person grants them, the tools accepted from those servers, and its skills. ${whatAPluginIs} Every member reads them.`,
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Low,
    inputSchema: pluginListInputSchema,
    result: { schema: pluginListResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Read,
  },
  {
    name: 'plugin_directory_list',
    namespace: 'plugin',
    answeredBy: CapabilityAnsweredBy.Company,
    privacyClass: 'workspace_company',
    policyResource: 'tool:plugin_directory_list',
    description: "List the plugin directory: the plugins a company can install by name, each read from its own plugin.json at the commit named. A directory is a git repository that keeps plugins under plugins/. installedVersion is set for one the company has. Every member reads it.",
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.High,
    inputSchema: pluginDirectoryListInputSchema,
    result: { schema: pluginDirectoryListResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Read,
  },
  {
    name: 'plugin_server_get',
    namespace: 'plugin',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'workspace_company',
    policyResource: 'tool:plugin_server_get',
    description: `Read one external server an installed plugin reaches: its address, where a person signs in to it, and each tool accepted from it with the descriptor generated for it. ${whatAPluginIs} The company's computer reads it to list and call those tools as the requester. Every member reads it.`,
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Low,
    modelVisibility: CapabilityModelVisibility.Hidden,
    inputSchema: pluginServerGetInputSchema,
    result: { schema: pluginServerGetResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Read,
  },
  {
    name: 'plugin_delete',
    namespace: 'plugin',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'workspace_company',
    policyResource: 'tool:plugin_delete',
    description: "Delete a plugin the company installed, so the tools accepted from its servers and its skills are offered no more. Only an administrator deletes one.",
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Low,
    inputSchema: pluginDeleteInputSchema,
    inputIntentSchema: pluginDeleteInputIntentSchema,
    result: { schema: pluginResultSchema, effects: [{ objectType: 'plugin', effect: ResourceMutationEffect.Deleted, resultField: 'pluginID', effectIdentity: ResourceEffectIdentity.ID }] },
    sideEffect: CapabilitySideEffect.Destructive,
  },
];

export type PluginSetInput = z.infer<typeof pluginSetInputSchema>;
export type PluginAddInput = z.infer<typeof pluginAddInputSchema>;
export type PluginUpdateInput = z.infer<typeof pluginUpdateInputSchema>;
export type PluginAcceptedTool = z.infer<typeof pluginAcceptedToolSchema>;
export type PluginDeleteInput = z.infer<typeof pluginDeleteInputSchema>;
export type PluginResult = z.infer<typeof pluginResultSchema>;
export type PluginListResult = z.infer<typeof pluginListResultSchema>;
export type PluginDirectoryListResult = z.infer<typeof pluginDirectoryListResultSchema>;
export type PluginServerGetInput = z.infer<typeof pluginServerGetInputSchema>;
export type PluginServerGetResult = z.infer<typeof pluginServerGetResultSchema>;
